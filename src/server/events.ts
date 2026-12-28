import { and, asc, eq, inArray, notInArray, sql } from "drizzle-orm";
import { Hono } from "hono";
import { createMiddleware } from "hono/factory";
import * as z from "zod";
import type { UserEnv } from "./auth";
import { circleRoutes, deleteEventWithCircles, reparseSpaces } from "./circles";
import type { Database } from "./db";
import { eventDays, eventMembers, events, eventTemplates, exhibits, maps } from "./db/schema";
import { BUDGET_MAX, DATE_MAX, DATE_MIN, DAYS_MAX, EVENT_NAME_MAX, MEMO_MAX, VENUE_MAX } from "./event-rules";
import { removeEventImages, sweepImages } from "./image-store";
import { imageRoutes } from "./images";
import { importRoutes } from "./imports";
import { impulseRoutes } from "./impulses";
import { mapRoutes } from "./maps";
import type { fetchPost } from "./oembed";
import { purchaseRoutes } from "./purchases";
import { INVALID, validJson } from "./valid-json";

const budget = z.int().min(0).max(BUDGET_MAX).nullable();

const eventValues = z.object({
  name: z.string().trim().min(1).max(EVENT_NAME_MAX),
  venue: z.string().trim().max(VENUE_MAX),
  memo: z.string().trim().max(MEMO_MAX),
  templateId: z.uuid(),
  budget,
  days: z
    .array(
      z.object({
        /** すでにある開催日の ID。日付を直しても、その日に登録したものが離れないようにする。 */
        id: z.uuid().optional(),
        date: z.iso.date().refine((date) => date >= DATE_MIN && date <= DATE_MAX),
        budget,
      }),
    )
    .min(1)
    .max(DAYS_MAX)
    .refine((days) => new Set(days.map((day) => day.date)).size === days.length)
    .refine((days) => {
      const ids = days.flatMap((day) => day.id ?? []);
      return new Set(ids).size === ids.length;
    }),
});

/** id は画面が決める。応答が届かずにやり直しても、同じイベントが2つできないようにする。 */
const createInput = eventValues.extend({ id: z.uuid() });
/** version は、画面を開いたときのもの。 */
const updateInput = eventValues.extend({ version: z.int() });

/** 日付の順に並べ、「1日目」などの呼び方を付ける。 */
const withLabels = <T extends { date: string }>(days: T[]) =>
  days.toSorted((a, b) => a.date.localeCompare(b.date)).map((day, i) => ({ ...day, label: `${i + 1}日目` }));

const dayColumns = { id: eventDays.id, date: eventDays.date, budget: eventDays.budget };

/** 送られた内容が、保存済みのイベントと同じか。開催日の順番は問わない。 */
async function isSaved(db: Database, { id, days, ...values }: z.infer<typeof createInput>) {
  const { name, venue, memo, templateId, budget } = events;
  const [saved] = await db.select({ name, venue, memo, templateId, budget }).from(events).where(eq(events.id, id));
  const savedDays = await db
    .select({ date: eventDays.date, budget: eventDays.budget })
    .from(eventDays)
    .where(eq(eventDays.eventId, id));
  const budgets = new Map(savedDays.map((day) => [day.date, day.budget]));
  return (
    saved !== undefined &&
    (Object.keys(saved) as (keyof typeof saved)[]).every((key) => saved[key] === values[key]) &&
    savedDays.length === days.length &&
    days.every((day) => budgets.get(day.date) === day.budget)
  );
}

/** 画面を開いた後に、イベントが変わっていた。 */
class Conflict extends Error {}
/** サークルか会場マップを登録してある開催日を外そうとした。 */
class DayInUse extends Error {}

async function templateExists(db: Database, id: string) {
  return (await db.$count(eventTemplates, eq(eventTemplates.id, id))) > 0;
}

export function eventRoutes(
  getDb: () => Database,
  imageDir: () => string | undefined,
  readPost: typeof fetchPost,
) {
  /**
   * イベントのメンバーだけを通す。`/:eventId` 以下の API には必ずこれを付ける。
   * ほかの人のイベントと、無いイベントは見分けられないようにする。
   */
  const requireMember = createMiddleware<UserEnv>(async (c, next) => {
    const eventId = z.uuid().safeParse(c.req.param("eventId"));
    const isMember =
      eventId.success &&
      (await getDb().$count(
        eventMembers,
        and(eq(eventMembers.eventId, eventId.data), eq(eventMembers.userId, c.get("user").id)),
      )) > 0;
    if (!isMember) return c.json({ error: "イベントが見つかりません" }, 404);
    await next();
  });

  /** サークルや頒布物などを消したあとに、使わなくなった画像も消す。 */
  const sweepAfterDelete = createMiddleware<UserEnv>(async (c, next) => {
    await next();
    if (c.req.method === "DELETE" && c.res.ok) await sweepImages(getDb(), imageDir(), c.req.param("eventId") ?? "");
  });

  return new Hono<UserEnv>()
    .use("/:eventId", requireMember)
    .use("/:eventId/*", requireMember)
    .use("/:eventId/*", sweepAfterDelete)
    .get("/", async (c) => {
      const db = getDb();
      const rows = await db
        .select({ id: events.id, name: events.name, venue: events.venue })
        .from(events)
        .innerJoin(eventMembers, eq(eventMembers.eventId, events.id))
        .where(eq(eventMembers.userId, c.get("user").id));
      const days = await db
        .select({ eventId: eventDays.eventId, date: eventDays.date })
        .from(eventDays)
        .where(
          inArray(
            eventDays.eventId,
            rows.map((row) => row.id),
          ),
        )
        .orderBy(asc(eventDays.date));
      return c.json(
        rows.map((row) => ({ ...row, dates: days.filter((day) => day.eventId === row.id).map((day) => day.date) })),
      );
    })
    .post("/", validJson(createInput), async (c) => {
      const db = getDb();
      const input = c.req.valid("json");
      const { days, ...values } = input;
      if (days.some((day) => day.id) || !(await templateExists(db, values.templateId))) {
        return c.json(INVALID, 400);
      }
      const userId = c.get("user").id;
      const result = await db.transaction(async (tx) => {
        const [event] = await tx
          .insert(events)
          .values({ ...values, ownerId: userId })
          .onConflictDoNothing({ target: events.id })
          .returning({ id: events.id });
        if (!event) {
          // やり直しなら、前に作ったものを返す。ほかの人のものなら、あることも教えない。
          const [existing] = await tx
            .select({ id: events.id })
            .from(events)
            .where(and(eq(events.id, values.id), eq(events.ownerId, userId)));
          return existing && { id: existing.id, created: false };
        }
        await tx.insert(eventMembers).values({ eventId: event.id, userId, role: "owner" });
        await tx.insert(eventDays).values(days.map(({ date, budget }) => ({ eventId: event.id, date, budget })));
        return { id: event.id, created: true };
      });
      if (!result) return c.json(INVALID, 400);
      if (!result.created && !(await isSaved(db, input))) {
        return c.json({ error: "このイベントは、別の内容で作成済みです" }, 409);
      }
      return c.json({ id: result.id }, 201);
    })
    .get("/:eventId", async (c) => {
      const db = getDb();
      const eventId = c.req.param("eventId");
      const [event] = await db
        .select({
          id: events.id,
          name: events.name,
          venue: events.venue,
          budget: events.budget,
          memo: events.memo,
          version: events.version,
          template: {
            id: eventTemplates.id,
            name: eventTemplates.name,
            spacePattern: eventTemplates.spacePattern,
            hallLabels: eventTemplates.hallLabels,
            hasAbSide: eventTemplates.hasAbSide,
          },
        })
        .from(events)
        .innerJoin(eventTemplates, eq(eventTemplates.id, events.templateId))
        .where(eq(events.id, eventId));
      // 確かめた直後に消されたとき。
      if (!event) return c.json({ error: "イベントが見つかりません" }, 404);
      const days = await db.select(dayColumns).from(eventDays).where(eq(eventDays.eventId, eventId));
      return c.json({ ...event, days: withLabels(days) });
    })
    .put("/:eventId", validJson(updateInput), async (c) => {
      const db = getDb();
      const eventId = c.req.param("eventId");
      const { days, version, ...values } = c.req.valid("json");
      if (!(await templateExists(db, values.templateId))) {
        return c.json(INVALID, 400);
      }
      try {
        await db.transaction(async (tx) => {
          const [before] = await tx
            .select({ templateId: events.templateId })
            .from(events)
            .where(eq(events.id, eventId));
          // 先にイベントの行を書き換えてロックし、同時に保存されても開催日が混ざらないようにする。
          const saved = await tx
            .update(events)
            .set({ ...values, version: sql`${events.version} + 1` })
            .where(and(eq(events.id, eventId), eq(events.version, version)))
            .returning({ id: events.id });
          if (saved.length === 0) throw new Conflict();
          const keep = days.flatMap((day) => day.id ?? []);
          const removed = and(eq(eventDays.eventId, eventId), notInArray(eventDays.id, keep));
          const inUse = await tx
            .select({ id: exhibits.id })
            .from(exhibits)
            .innerJoin(eventDays, eq(eventDays.id, exhibits.dayId))
            .where(removed)
            .limit(1);
          const mapInUse = await tx
            .select({ id: maps.id })
            .from(maps)
            .innerJoin(eventDays, eq(eventDays.id, maps.dayId))
            .where(removed)
            .limit(1);
          if (inUse.length > 0 || mapInUse.length > 0) throw new DayInUse();
          await tx.delete(eventDays).where(removed);
          for (const { id, date, budget } of days) {
            if (!id) {
              await tx.insert(eventDays).values({ eventId, date, budget });
              continue;
            }
            const updated = await tx
              .update(eventDays)
              .set({ date, budget })
              .where(and(eq(eventDays.id, id), eq(eventDays.eventId, eventId)))
              .returning({ id: eventDays.id });
            if (updated.length === 0) throw new Conflict();
          }
          if (before.templateId !== values.templateId) await reparseSpaces(tx, eventId, values.templateId);
        });
      } catch (error) {
        if (error instanceof DayInUse) {
          return c.json({ error: "外した開催日に、サークルか会場マップが登録されています" }, 422);
        }
        if (!(error instanceof Conflict)) throw error;
        return c.json({ error: "イベントがほかの端末で変わっています。開き直してください" }, 409);
      }
      return c.json({ id: eventId });
    })
    .delete("/:eventId", async (c) => {
      const eventId = c.req.param("eventId");
      await deleteEventWithCircles(getDb(), eventId);
      await removeEventImages(imageDir(), eventId);
      return c.body(null, 204);
    })
    .route("/", circleRoutes(getDb))
    .route("/", purchaseRoutes(getDb))
    .route("/", impulseRoutes(getDb))
    .route("/", imageRoutes(getDb, imageDir))
    .route("/", mapRoutes(getDb))
    .route("/", importRoutes(getDb, readPost));
}

export function eventTemplateRoutes(getDb: () => Database) {
  return new Hono<UserEnv>().get("/", async (c) =>
    c.json(
      await getDb()
        .select({ id: eventTemplates.id, name: eventTemplates.name })
        .from(eventTemplates)
        .orderBy(asc(eventTemplates.name)),
    ),
  );
}
