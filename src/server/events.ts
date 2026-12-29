import { and, asc, eq, inArray, notInArray, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { Hono } from "hono";
import { createMiddleware } from "hono/factory";
import * as z from "zod";
import type { EventEnv, UserEnv } from "./auth";
import { circleRoutes, deleteEventWithCircles, reparseSpaces } from "./circles";
import { copyRoutes } from "./copies";
import type { Database } from "./db";
import { eventDays, eventMembers, events, eventTemplates, exhibits, groupMembers, groups, maps, users } from "./db/schema";
import { ACCEPTED_ERROR, askAgain, ErrandAccepted } from "./errand-changes";
import { canSeeErrandImage, eventErrandRoutes } from "./errands";
import { BUDGET_MAX, DATE_MAX, DATE_MIN, DAYS_MAX, EVENT_NAME_MAX, MEMO_MAX, VENUE_MAX } from "./event-rules";
import { eventRole } from "./event-access";
import { canEdit } from "./group-rules";
import { IMAGE_SIZES } from "./image-rules";
import { removeEventImages, sweepImages } from "./image-store";
import { imageRoutes } from "./images";
import { importRoutes } from "./imports";
import { impulseRoutes } from "./impulses";
import { mapRoutes } from "./maps";
import type { fetchPost } from "./oembed";
import { purchaseRoutes } from "./purchases";
import { eventSettlementRoutes } from "./settlements";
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

/** 画像を読む URL。 */
const IMAGE_PATH = new RegExp(`/images/([0-9a-f-]{36})/(?:${IMAGE_SIZES.join("|")})$`, "i");

/** 共有されたイベントの持ち主と、共有されているグループ。myEvent は、取り込む先になる自分のイベント。 */
async function readShared(db: Database, eventId: string, userId: string) {
  const [owner] = await db
    .select({ name: users.name })
    .from(events)
    .innerJoin(users, eq(users.id, events.ownerId))
    .where(eq(events.id, eventId));
  const me = alias(groupMembers, "me");
  const rows = await db
    .select({ id: groups.id, name: groups.name, eventId: events.id, eventName: events.name })
    .from(groupMembers)
    .innerJoin(groups, eq(groups.id, groupMembers.groupId))
    .innerJoin(me, and(eq(me.groupId, groups.id), eq(me.userId, userId)))
    .leftJoin(events, eq(events.id, me.eventId))
    .where(eq(groupMembers.eventId, eventId))
    .orderBy(asc(groups.createdAt), asc(groups.id));
  return {
    owner: owner?.name ?? "",
    groups: rows.map(({ id, name, eventId, eventName }) => ({
      id,
      name,
      myEvent: eventId ? { id: eventId, name: eventName ?? "" } : null,
    })),
  };
}

async function templateExists(db: Database, id: string) {
  return (await db.$count(eventTemplates, eq(eventTemplates.id, id))) > 0;
}

export function eventRoutes(
  getDb: () => Database,
  imageDir: () => string | undefined,
  readPost: typeof fetchPost,
) {
  /**
   * イベントの持ち主と、グループで共有された人だけを通す。`/:eventId` 以下の API には必ずこれを付ける。
   * 開けないイベントと、無いイベントは見分けられないようにする。
   * 共有された人には、読むことだけを許す。後から足した API も、ここで守られる。
   */
  const requireAccess = createMiddleware<EventEnv>(async (c, next) => {
    const eventId = z.uuid().safeParse(c.req.param("eventId"));
    let role = eventId.success ? await eventRole(getDb(), eventId.data, c.get("user").id) : null;
    // お使いを頼まれた人は、グループを抜けたあとも、頼まれたものの画像だけは見られる。
    const imageId = z.uuid().safeParse(IMAGE_PATH.exec(c.req.path)?.[1]);
    if (!role && c.req.method === "GET" && eventId.success && imageId.success) {
      if (await canSeeErrandImage(getDb(), eventId.data, imageId.data, c.get("user").id)) role = "viewer";
    }
    if (!role) return c.json({ error: "イベントが見つかりません" }, 404);
    if (c.req.method !== "GET" && !canEdit(role)) return c.json({ error: "ほかの人のイベントは変更できません" }, 403);
    c.set("role", role);
    await next();
  });

  /** サークルや頒布物などを消したあとに、使わなくなった画像も消す。 */
  const sweepAfterDelete = createMiddleware<UserEnv>(async (c, next) => {
    await next();
    if (c.req.method === "DELETE" && c.res.ok) await sweepImages(getDb(), imageDir(), c.req.param("eventId") ?? "");
  });

  return new Hono<EventEnv>()
    .use("/:eventId", requireAccess)
    .use("/:eventId/*", requireAccess)
    .use("/:eventId/*", sweepAfterDelete)
    .get("/", async (c) => {
      const db = getDb();
      const rows = await db
        .select({ id: events.id, name: events.name, venue: events.venue })
        .from(events)
        .innerJoin(eventMembers, eq(eventMembers.eventId, events.id))
        .where(and(eq(eventMembers.userId, c.get("user").id), eq(eventMembers.role, "owner")));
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
      const role = c.get("role");
      const isMine = canEdit(role);
      // 予算とメモは持ち主だけのものなので、共有された人には見せない。
      return c.json({
        ...event,
        budget: isMine ? event.budget : null,
        memo: isMine ? event.memo : "",
        role,
        /** グループに共有しているか。していれば、お使いを頼める。 */
        inGroup: isMine && (await db.$count(groupMembers, eq(groupMembers.eventId, eventId))) > 0,
        /** ほかの人のイベントを開いているときだけ入る。 */
        shared: isMine ? null : await readShared(db, eventId, c.get("user").id),
        days: withLabels(days.map((day) => ({ ...day, budget: isMine ? day.budget : null }))),
      });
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
          // 日付が変わる日のお使いは、もう一度承諾してもらう。購入済のものは、そのまま残す。
          const dates = await tx.select(dayColumns).from(eventDays).where(eq(eventDays.eventId, eventId));
          const moved = dates.filter((day) => days.some(({ id, date }) => id === day.id && date !== day.date));
          await askAgain(
            tx,
            inArray(
              exhibits.dayId,
              moved.map(({ id }) => id),
            ),
            { keepBought: true },
          );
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
      try {
        await deleteEventWithCircles(getDb(), eventId);
      } catch (error) {
        if (!(error instanceof ErrandAccepted)) throw error;
        return c.json(ACCEPTED_ERROR, 422);
      }
      await removeEventImages(imageDir(), eventId);
      return c.body(null, 204);
    })
    .route("/", circleRoutes(getDb))
    .route("/", purchaseRoutes(getDb))
    .route("/", impulseRoutes(getDb))
    .route("/", imageRoutes(getDb, imageDir))
    .route("/", mapRoutes(getDb))
    .route("/", importRoutes(getDb, readPost))
    .route("/", copyRoutes(getDb, imageDir))
    .route("/", eventErrandRoutes(getDb))
    .route("/", eventSettlementRoutes(getDb));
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
