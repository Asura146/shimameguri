import { and, asc, eq, inArray, type SQL, sql } from "drizzle-orm";
import { Hono } from "hono";
import * as z from "zod";
import type { UserEnv } from "./auth";
import type { Database } from "./db";
import { exhibits, items, purchases } from "./db/schema";
import { BUDGET_MAX } from "./event-rules";
import { ITEM_KINDS, ITEM_TITLE_MAX, PRICE_MAX, PRIORITIES, PURCHASE_STATUSES, QTY_MAX } from "./item-rules";
import { resolveRecord } from "./record-rules";
import { INVALID, validJson } from "./valid-json";

/** 頒布物と、買う数量・優先度。お品書きの取り込みでも使う。 */
export const itemFields = {
  title: z.string().trim().min(1).max(ITEM_TITLE_MAX),
  kind: z.enum(ITEM_KINDS),
  price: z.int().min(0).max(PRICE_MAX).nullable(),
  qty: z.int().min(1).max(QTY_MAX),
  priority: z.enum(PRIORITIES),
};

const itemValues = z.object({
  /** どの配置(開催日)の頒布物か。 */
  exhibitId: z.uuid(),
  ...itemFields,
});

/** id と version の使い方はイベントと同じ。購入の ID も画面が決める。 */
const createInput = itemValues.extend({ id: z.uuid(), purchaseId: z.uuid() });
const updateInput = itemValues.extend({ version: z.int() });

const recordInput = z
  .object({
    status: z.enum(PURCHASE_STATUSES),
    /** 払った合計。買っていないのに支払額だけが残らないようにする。 */
    paidAmount: z.int().min(0).max(BUDGET_MAX).nullable(),
    /** 端末で記録した日時と、そのとき知っていた記録の日時。使い方は record-rules.ts を見る。 */
    recordedAt: z.iso.datetime(),
    seen: z.array(z.iso.datetime()).max(1000),
  })
  .refine(({ status, paidAmount }) => status === "bought" || paidAmount === null);

const ITEM_NOT_FOUND = { error: "頒布物が見つかりません" };
const PURCHASE_NOT_FOUND = { error: "購入が見つかりません" };

/** 保存を取り消すために投げる。 */
class BadReference extends Error {}

/** イベントの購入を、頒布物を登録した順に返す。 */
const readPurchases = (db: Database, eventId: string, where?: SQL) =>
  db
    .select({
      id: purchases.id,
      assigneeId: purchases.assigneeId,
      qty: purchases.qty,
      priority: purchases.priority,
      status: purchases.status,
      paidAmount: purchases.paidAmount,
      recordedAt: purchases.recordedAt,
      updatedAt: purchases.updatedAt,
      item: {
        id: items.id,
        exhibitId: items.exhibitId,
        title: items.title,
        kind: items.kind,
        price: items.price,
        imageId: items.imageId,
        version: items.version,
      },
    })
    .from(purchases)
    .innerJoin(items, eq(items.id, purchases.itemId))
    .innerJoin(exhibits, eq(exhibits.id, items.exhibitId))
    .where(and(eq(exhibits.eventId, eventId), where))
    .orderBy(asc(items.createdAt), asc(items.id), asc(purchases.createdAt));

/** このイベントの配置か確かめ、保存が終わるまで消されないようにする。 */
async function lockExhibit(tx: Database, eventId: string, exhibitId: string) {
  const rows = await tx
    .select({ id: exhibits.id })
    .from(exhibits)
    .where(and(eq(exhibits.id, exhibitId), eq(exhibits.eventId, eventId)))
    .for("key share");
  if (rows.length === 0) throw new BadReference();
}

/** イベントの頒布物と購入。開いてよいかどうかは、組み込む側(eventRoutes)が先に確かめる。 */
export function purchaseRoutes(getDb: () => Database) {
  /** このイベントの配置。ほかのイベントの頒布物に触れないよう、書き換えと削除の条件に必ず入れる。 */
  const inEvent = (eventId: string) =>
    getDb().select({ id: exhibits.id }).from(exhibits).where(eq(exhibits.eventId, eventId));

  return (
    new Hono<UserEnv>()
      .get("/:eventId/purchases", async (c) => c.json(await readPurchases(getDb(), c.req.param("eventId"))))
      /**
       * 購入状況と支払額を記録する。圏外で記録したものは、通信が戻ってから届く。
       * ほかの端末の記録を残すこともあるので、保存されている内容を返す。
       */
      .put("/:eventId/purchases/:purchaseId", validJson(recordInput), async (c) => {
        const db = getDb();
        const purchaseId = z.uuid().safeParse(c.req.param("purchaseId"));
        if (!purchaseId.success) return c.json(PURCHASE_NOT_FOUND, 404);
        const { status, paidAmount, recordedAt, seen } = c.req.valid("json");
        const eventItems = db
          .select({ id: items.id })
          .from(items)
          .where(inArray(items.exhibitId, inEvent(c.req.param("eventId"))));
        const result = await db.transaction(async (tx) => {
          // 2台から同時に届いても、1件ずつ比べる。
          const [saved] = await tx
            .select({
              status: purchases.status,
              paidAmount: purchases.paidAmount,
              recordedAt: purchases.recordedAt,
            })
            .from(purchases)
            .where(and(eq(purchases.id, purchaseId.data), inArray(purchases.itemId, eventItems)))
            .for("update");
          if (!saved) return null;
          const next = resolveRecord(
            { ...saved, recordedAt: saved.recordedAt?.getTime() ?? null },
            { status, paidAmount, recordedAt: Date.parse(recordedAt), seen: seen.map((date) => Date.parse(date)) },
          );
          if (!next) return saved;
          const values = { ...next, recordedAt: new Date(next.recordedAt) };
          await tx.update(purchases).set(values).where(eq(purchases.id, purchaseId.data));
          return values;
        });
        return result ? c.json({ id: purchaseId.data, ...result }) : c.json(PURCHASE_NOT_FOUND, 404);
      })
      /** 頒布物を、自分が買うものとして登録する。 */
      .post("/:eventId/items", validJson(createInput), async (c) => {
        const db = getDb();
        const eventId = c.req.param("eventId");
        const { id, purchaseId, exhibitId, title, kind, price, qty, priority } = c.req.valid("json");
        try {
          await db.transaction(async (tx) => {
            await lockExhibit(tx, eventId, exhibitId);
            const created = await tx
              .insert(items)
              .values({ id, exhibitId, title, kind, price })
              .onConflictDoNothing({ target: items.id })
              .returning({ id: items.id });
            if (created.length === 0) return;
            const planned = await tx
              .insert(purchases)
              .values({ id: purchaseId, itemId: id, assigneeId: c.get("user").id, qty, priority })
              .onConflictDoNothing({ target: purchases.id })
              .returning({ id: purchases.id });
            if (planned.length === 0) throw new BadReference();
          });
        } catch (error) {
          if (!(error instanceof BadReference)) throw error;
          return c.json(INVALID, 400);
        }
        // やり直しで前に作ったものが残っていても、同じ内容なら成功とする。
        const [saved] = await readPurchases(db, eventId, eq(items.id, id));
        if (!saved) return c.json(INVALID, 400);
        const isSame =
          saved.id === purchaseId &&
          saved.item.exhibitId === exhibitId &&
          saved.item.title === title &&
          saved.item.kind === kind &&
          saved.item.price === price &&
          saved.qty === qty &&
          saved.priority === priority;
        if (!isSame) return c.json({ error: "この頒布物は、別の内容で登録済みです" }, 409);
        return c.json({ id }, 201);
      })
      /** 頒布物と、買う数量・優先度を直す。購入状況と支払額は変えない。 */
      .put("/:eventId/items/:itemId", validJson(updateInput), async (c) => {
        const db = getDb();
        const eventId = c.req.param("eventId");
        const itemId = z.uuid().safeParse(c.req.param("itemId"));
        if (!itemId.success) return c.json(ITEM_NOT_FOUND, 404);
        const { version, qty, priority, ...values } = c.req.valid("json");
        const isTarget = and(eq(items.id, itemId.data), inArray(items.exhibitId, inEvent(eventId)));
        if ((await db.$count(items, isTarget)) === 0) return c.json(ITEM_NOT_FOUND, 404);
        try {
          const saved = await db.transaction(async (tx) => {
            await lockExhibit(tx, eventId, values.exhibitId);
            const updated = await tx
              .update(items)
              .set({ ...values, version: sql`${items.version} + 1` })
              .where(and(isTarget, eq(items.version, version)))
              .returning({ id: items.id });
            if (updated.length === 0) return false;
            await tx.update(purchases).set({ qty, priority }).where(eq(purchases.itemId, itemId.data));
            return true;
          });
          if (!saved) return c.json({ error: "頒布物がほかの端末で変わっています。開き直してください" }, 409);
        } catch (error) {
          if (!(error instanceof BadReference)) throw error;
          return c.json(INVALID, 400);
        }
        return c.json({ id: itemId.data });
      })
      .delete("/:eventId/items/:itemId", async (c) => {
        const itemId = z.uuid().safeParse(c.req.param("itemId"));
        if (!itemId.success) return c.json(ITEM_NOT_FOUND, 404);
        const deleted = await getDb()
          .delete(items)
          .where(and(eq(items.id, itemId.data), inArray(items.exhibitId, inEvent(c.req.param("eventId")))))
          .returning({ id: items.id });
        return deleted.length > 0 ? c.body(null, 204) : c.json(ITEM_NOT_FOUND, 404);
      })
  );
}
