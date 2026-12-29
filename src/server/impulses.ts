import { and, asc, eq, type SQL, sql } from "drizzle-orm";
import { Hono } from "hono";
import * as z from "zod";
import type { UserEnv } from "./auth";
import type { Database } from "./db";
import { eventDays, exhibits, items, purchases } from "./db/schema";
import { BUDGET_MAX } from "./event-rules";
import { PLACE_MAX } from "./item-rules";
import { INVALID, validJson } from "./valid-json";

const impulseValues = z.object({
  /** サークル名かスペース番号。 */
  place: z.string().trim().min(1).max(PLACE_MAX),
  /** 払った合計。 */
  amount: z.int().min(0).max(BUDGET_MAX),
  dayId: z.uuid().nullable(),
});

/** id は端末が決める。recordedAt は、端末で記録した日時。 */
const createInput = impulseValues.extend({ id: z.uuid(), recordedAt: z.iso.datetime() });
const updateInput = impulseValues.extend({
  version: z.int(),
  /** 紐づける配置と、その配置の頒布物。 */
  exhibitId: z.uuid().nullable(),
  itemId: z.uuid().nullable(),
});

const NOT_FOUND = { error: "突発購入が見つかりません" };

/** 保存を取り消すために投げる。 */
class BadReference extends Error {}

/** イベントの突発購入を、記録した順に返す。 */
async function readImpulses(db: Database, eventId: string, where?: SQL) {
  const rows = await db
    .select({
      id: purchases.id,
      assigneeId: purchases.assigneeId,
      place: purchases.place,
      amount: purchases.paidAmount,
      recordedAt: purchases.recordedAt,
      version: purchases.version,
      // 配置や頒布物の開催日を後で変えても、紐づけた先と食い違わないようにする。
      dayId: sql<string | null>`coalesce(${exhibits.dayId}, ${purchases.dayId})`,
      exhibitId: exhibits.id,
      itemId: purchases.linkedItemId,
      imageId: purchases.imageId,
    })
    .from(purchases)
    .leftJoin(items, eq(items.id, purchases.linkedItemId))
    .leftJoin(exhibits, eq(exhibits.id, sql`coalesce(${items.exhibitId}, ${purchases.exhibitId})`))
    .where(and(eq(purchases.eventId, eventId), eq(purchases.source, "impulse"), where))
    .orderBy(asc(purchases.recordedAt), asc(purchases.id));
  // place と amount は、突発購入なら必ず入っている(DB の制約)。
  return rows.map(({ place, amount, ...row }) => ({ ...row, place: place ?? "", amount: amount ?? 0 }));
}

/** 以下の lock は、このイベントのものか確かめ、保存が終わるまで消されないようにする。 */
async function lockDay(tx: Database, eventId: string, dayId: string) {
  const [day] = await tx
    .select({ id: eventDays.id })
    .from(eventDays)
    .where(and(eq(eventDays.id, dayId), eq(eventDays.eventId, eventId)))
    .for("key share");
  return day;
}

async function lockExhibit(tx: Database, eventId: string, exhibitId: string) {
  const [exhibit] = await tx
    .select({ id: exhibits.id, dayId: exhibits.dayId })
    .from(exhibits)
    .where(and(eq(exhibits.id, exhibitId), eq(exhibits.eventId, eventId)))
    .for("key share");
  return exhibit;
}

async function lockItem(tx: Database, exhibitId: string, itemId: string) {
  const [item] = await tx
    .select({ id: items.id })
    .from(items)
    .where(and(eq(items.id, itemId), eq(items.exhibitId, exhibitId)))
    .for("key share");
  return item;
}

/** 突発購入。開いてよいかどうかは、組み込む側(eventRoutes)が先に確かめる。 */
export function impulseRoutes(getDb: () => Database) {
  const isTarget = (eventId: string, id: string) =>
    and(eq(purchases.id, id), eq(purchases.eventId, eventId), eq(purchases.source, "impulse"));

  return (
    new Hono<UserEnv>()
      .get("/:eventId/impulses", async (c) => c.json(await readImpulses(getDb(), c.req.param("eventId"))))
      /** 圏外で記録したものは、通信が戻ってから届く。払った記録を失わないよう、できるだけ断らない。 */
      .post("/:eventId/impulses", validJson(createInput), async (c) => {
        const db = getDb();
        const eventId = c.req.param("eventId");
        const { id, place, amount, dayId, recordedAt } = c.req.valid("json");
        await db.transaction(async (tx) => {
          // 届くまでに開催日が外されていたら、日の無い購入として残す。
          const day = dayId === null ? undefined : await lockDay(tx, eventId, dayId);
          await tx
            .insert(purchases)
            .values({
              id,
              source: "impulse",
              eventId,
              assigneeId: c.get("user").id,
              place,
              dayId: day?.id ?? null,
              qty: 1,
              priority: "want",
              status: "bought",
              paidAmount: amount,
              recordedAt: new Date(recordedAt),
            })
            .onConflictDoNothing({ target: purchases.id });
        });
        // 応答が届かずに送り直したものなら、その間に編集されていても、今の内容のまま成功とする。
        const [saved] = await readImpulses(db, eventId, eq(purchases.id, id));
        return saved ? c.json(saved, 201) : c.json(INVALID, 400);
      })
      /** 内容を直し、サークルと頒布物に紐づける。 */
      .put("/:eventId/impulses/:impulseId", validJson(updateInput), async (c) => {
        const db = getDb();
        const eventId = c.req.param("eventId");
        const id = z.uuid().safeParse(c.req.param("impulseId"));
        if (!id.success || (await db.$count(purchases, isTarget(eventId, id.data))) === 0) {
          return c.json(NOT_FOUND, 404);
        }
        const { version, place, amount, dayId, exhibitId, itemId } = c.req.valid("json");
        try {
          const saved = await db.transaction(async (tx) => {
            const exhibit = exhibitId === null ? null : await lockExhibit(tx, eventId, exhibitId);
            if (exhibit === undefined) throw new BadReference();
            if (itemId !== null && !(exhibit && (await lockItem(tx, exhibit.id, itemId)))) throw new BadReference();
            if (!exhibit && dayId !== null && !(await lockDay(tx, eventId, dayId))) throw new BadReference();
            return tx
              .update(purchases)
              .set({
                place,
                paidAmount: amount,
                dayId: exhibit ? exhibit.dayId : dayId,
                exhibitId,
                linkedItemId: itemId,
                version: sql`${purchases.version} + 1`,
              })
              .where(and(isTarget(eventId, id.data), eq(purchases.version, version)))
              .returning({ id: purchases.id });
          });
          if (saved.length === 0) {
            return c.json({ error: "突発購入がほかの端末で変わっています。開き直してください" }, 409);
          }
        } catch (error) {
          if (!(error instanceof BadReference)) throw error;
          return c.json(INVALID, 400);
        }
        return c.json({ id: id.data });
      })
      .delete("/:eventId/impulses/:impulseId", async (c) => {
        const id = z.uuid().safeParse(c.req.param("impulseId"));
        if (!id.success) return c.json(NOT_FOUND, 404);
        const deleted = await getDb()
          .delete(purchases)
          .where(isTarget(c.req.param("eventId"), id.data))
          .returning({ id: purchases.id });
        return deleted.length > 0 ? c.body(null, 204) : c.json(NOT_FOUND, 404);
      })
  );
}
