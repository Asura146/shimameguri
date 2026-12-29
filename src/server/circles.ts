import { and, asc, eq, inArray, notExists, notInArray, sql } from "drizzle-orm";
import { Hono } from "hono";
import * as z from "zod";
import { compareSpaces, parseSpace } from "@/lib/parser/space";
import type { EventEnv } from "./auth";
import { AUTHORS_MAX, CIRCLE_NAME_MAX, SPACE_MAX, VISIT_ORDER_MAX, X_HANDLE } from "./circle-rules";
import type { Database } from "./db";
import { circleAuthors, circles, eventDays, events, eventTemplates, exhibits, images, items, menuImages } from "./db/schema";
import { ACCEPTED_ERROR, askAgain, ErrandAccepted, leaveAssigned, refuseAccepted } from "./errand-changes";
import { refuseUnsettled } from "./payments";
import { DAYS_MAX, MEMO_MAX } from "./event-rules";
import { canEdit, type EventRole } from "./group-rules";
import { INVALID, validJson } from "./valid-json";

const isUnique = (values: string[]) => new Set(values).size === values.length;

export const authorInput = z
  .object({
    name: z.string().trim().max(CIRCLE_NAME_MAX),
    xHandle: z.union([z.literal(""), z.string().regex(X_HANDLE)]),
  })
  .refine((author) => author.name || author.xHandle);

const circleValues = z.object({
  name: z.string().trim().min(1).max(CIRCLE_NAME_MAX),
  /** 著者。合同サークルでは2人以上になる。 */
  authors: z.array(authorInput).max(AUTHORS_MAX),
  /** 開催日ごとの配置。 */
  exhibits: z
    .array(
      z.object({
        /** すでにある配置の ID。直しても、その配置に登録したものが離れないようにする。 */
        id: z.uuid().optional(),
        dayId: z.uuid(),
        spaceRaw: z.string().trim().max(SPACE_MAX),
        visitOrder: z.int().min(1).max(VISIT_ORDER_MAX).nullable(),
        memo: z.string().trim().max(MEMO_MAX),
      }),
    )
    .min(1)
    .max(DAYS_MAX)
    .refine((rows) => isUnique(rows.map((row) => row.dayId)))
    .refine((rows) => isUnique(rows.flatMap((row) => row.id ?? []))),
});

/** id と version の使い方はイベントと同じ。 */
const createInput = circleValues.extend({ id: z.uuid() });
const updateInput = circleValues.extend({ version: z.int() });

const NOT_FOUND = { error: "サークルが見つかりません" };

/** 送られた開催日や配置が、このイベントに無い。保存を取り消すために投げる。 */
export class BadReference extends Error {}
/** 画面を開いた後に、サークルが変わっていた。 */
export class Conflict extends Error {}
/** 頒布物かお品書きを登録してある配置を外そうとした。 */
class ExhibitInUse extends Error {}

/** スペース番号と、それを分けた列。 */
export const spaceColumns = (spaceRaw: string, pattern: string | null) => ({
  spaceRaw,
  ...(parseSpace(spaceRaw, pattern) ?? { hall: null, block: null, number: null, side: null }),
});

const exhibitColumns = {
  id: exhibits.id,
  dayId: exhibits.dayId,
  spaceRaw: exhibits.spaceRaw,
  hall: exhibits.hall,
  block: exhibits.block,
  number: exhibits.number,
  side: exhibits.side,
  visitOrder: exhibits.visitOrder,
  memo: exhibits.memo,
};

const authorColumns = { name: circleAuthors.name, xHandle: circleAuthors.xHandle };

/** 配置に、お品書きの画像の ID を登録した順に付ける。 */
export async function withMenus<T extends { id: string }>(db: Database, rows: T[]) {
  const menus = await db
    .select({ imageId: menuImages.imageId, exhibitId: menuImages.exhibitId })
    .from(menuImages)
    .innerJoin(images, eq(images.id, menuImages.imageId))
    .where(
      inArray(
        menuImages.exhibitId,
        rows.map((row) => row.id),
      ),
    )
    .orderBy(asc(images.createdAt), asc(images.id));
  return rows.map((row) => ({
    ...row,
    menuImageIds: menus.filter(({ exhibitId }) => exhibitId === row.id).map(({ imageId }) => imageId),
  }));
}

/** 著者を入れ替える。著者には何も紐づかないので、毎回作り直す。 */
async function saveAuthors(tx: Database, circleId: string, authors: z.infer<typeof circleValues>["authors"]) {
  await tx.delete(circleAuthors).where(eq(circleAuthors.circleId, circleId));
  if (authors.length === 0) return;
  await tx.insert(circleAuthors).values(authors.map((author, position) => ({ circleId, position, ...author })));
}

/** 4つの列を、分けられたときだけ入る space にまとめる。 */
export function withSpace<
  T extends { hall: string | null; block: string | null; number: number | null; side: string | null },
>({ hall, block, number, side, ...row }: T) {
  const parsed = hall !== null && block !== null && number !== null && side !== null;
  return { ...row, space: parsed ? { hall, block, number, side } : null };
}

async function readCircle(db: Database, eventId: string, circleId: string) {
  const [circle] = await db
    .select({
      id: circles.id,
      name: circles.name,
      iconImageId: circles.iconImageId,
      version: circles.version,
    })
    .from(circles)
    .where(eq(circles.id, circleId));
  const authors = await db
    .select(authorColumns)
    .from(circleAuthors)
    .where(eq(circleAuthors.circleId, circleId))
    .orderBy(asc(circleAuthors.position));
  const rows = await db
    .select(exhibitColumns)
    .from(exhibits)
    .innerJoin(eventDays, eq(eventDays.id, exhibits.dayId))
    .where(and(eq(exhibits.circleId, circleId), eq(exhibits.eventId, eventId)))
    .orderBy(eventDays.date);
  // 配置が無ければ、ほかのイベントのサークル。あることも教えない。
  return circle && rows.length > 0
    ? { ...circle, authors, exhibits: (await withMenus(db, rows)).map(withSpace) }
    : null;
}

/** 巡回順とメモは持ち主だけのものなので、共有された人には見せない。 */
const hidePrivate = <T extends { visitOrder: number | null; memo: string }>(role: EventRole, row: T): T =>
  canEdit(role) ? row : { ...row, visitOrder: null, memo: "" };

/** 送られた内容が、保存済みのサークルと同じか。配置の順番は問わない。 */
function isSame(saved: NonNullable<Awaited<ReturnType<typeof readCircle>>>, input: z.infer<typeof circleValues>) {
  const key = (circle: z.infer<typeof circleValues>) =>
    JSON.stringify([
      circle.name,
      circle.authors.map(({ name, xHandle }) => [name, xHandle]),
      circle.exhibits
        .map(({ dayId, spaceRaw, visitOrder, memo }) => [dayId, spaceRaw, visitOrder, memo])
        .toSorted(([a], [b]) => String(a).localeCompare(String(b))),
    ]);
  return key(saved) === key(input);
}

/**
 * イベントの書式を読み、開催日がこのイベントのものか確かめる。
 * イベントの行をロックし、保存が終わるまでテンプレートと開催日が変わらないようにする。
 */
export async function lockEvent(tx: Database, eventId: string, rows: { dayId: string }[]) {
  const [event] = await tx
    .select({ spacePattern: eventTemplates.spacePattern })
    .from(events)
    .innerJoin(eventTemplates, eq(eventTemplates.id, events.templateId))
    .where(eq(events.id, eventId))
    .for("share", { of: events });
  const dayIds = rows.map((row) => row.dayId);
  const known = await tx.$count(eventDays, and(eq(eventDays.eventId, eventId), inArray(eventDays.id, dayIds)));
  if (!event || known !== rows.length) throw new BadReference();
  return event.spacePattern;
}

/** サークルを、著者と配置ごと登録する。同じ ID が登録済みなら、何もせずに false を返す。 */
export async function insertCircle(
  tx: Database,
  eventId: string,
  { exhibits: rows, authors, id, name }: z.infer<typeof createInput>,
) {
  const pattern = await lockEvent(tx, eventId, rows);
  const created = await tx
    .insert(circles)
    .values({ id, name })
    .onConflictDoNothing({ target: circles.id })
    .returning({ id: circles.id });
  if (created.length === 0) return false;
  await saveAuthors(tx, id, authors);
  await tx.insert(exhibits).values(
    rows.map(({ dayId, spaceRaw, visitOrder, memo }) => ({
      eventId,
      circleId: id,
      dayId,
      visitOrder,
      memo,
      ...spaceColumns(spaceRaw, pattern),
    })),
  );
  return true;
}

/** 配置が1つも無くなったサークルを消す。 */
async function deleteUnused(tx: Database, circleIds: string[]) {
  await tx
    .delete(circles)
    .where(
      and(
        inArray(circles.id, circleIds),
        notExists(tx.select({ id: exhibits.id }).from(exhibits).where(eq(exhibits.circleId, circles.id))),
      ),
    );
}

/** イベントを、そのサークルごと消す。頼んだか頼まれたお使いで、承諾済みのものか精算の残りがあれば、ErrandAccepted を投げる。 */
export async function deleteEventWithCircles(db: Database, eventId: string) {
  await db.transaction(async (tx) => {
    // 先にロックし、消している間にサークルが足されて取り残されるのを防ぐ。
    await tx.select({ id: events.id }).from(events).where(eq(events.id, eventId)).for("update");
    await refuseAccepted(tx, eq(exhibits.eventId, eventId));
    await leaveAssigned(tx, eventId);
    await refuseUnsettled(tx, eventId);
    const rows = await tx
      .selectDistinct({ id: exhibits.circleId })
      .from(exhibits)
      .where(eq(exhibits.eventId, eventId));
    await tx.delete(events).where(eq(events.id, eventId));
    await deleteUnused(
      tx,
      rows.map((row) => row.id),
    );
  });
}

/** テンプレートを替えたときに、イベントのスペース番号を新しい書式で分け直す。 */
export async function reparseSpaces(tx: Database, eventId: string, templateId: string) {
  const [template] = await tx
    .select({ spacePattern: eventTemplates.spacePattern })
    .from(eventTemplates)
    .where(eq(eventTemplates.id, templateId));
  const rows = await tx
    .select({ id: exhibits.id, spaceRaw: exhibits.spaceRaw })
    .from(exhibits)
    .where(eq(exhibits.eventId, eventId));
  for (const { id, spaceRaw } of rows) {
    await tx.update(exhibits).set(spaceColumns(spaceRaw, template.spacePattern)).where(eq(exhibits.id, id));
  }
}

/** イベントのサークル。開いてよいかどうかは、組み込む側(eventRoutes)が先に確かめる。 */
export function circleRoutes(getDb: () => Database) {
  return (
    new Hono<EventEnv>()
      /** 配置を1件ずつ、開催日・ホール・ブロックの順に返す。2日出るサークルは2件になる。 */
      .get("/:eventId/circles", async (c) => {
        const db = getDb();
        const eventId = c.req.param("eventId");
        const [event] = await db
          .select({ hallLabels: eventTemplates.hallLabels })
          .from(events)
          .innerJoin(eventTemplates, eq(eventTemplates.id, events.templateId))
          .where(eq(events.id, eventId));
        const rows = await db
          .select({
            ...exhibitColumns,
            date: eventDays.date,
            circle: { id: circles.id, name: circles.name, iconImageId: circles.iconImageId, version: circles.version },
          })
          .from(exhibits)
          .innerJoin(circles, eq(circles.id, exhibits.circleId))
          .innerJoin(eventDays, eq(eventDays.id, exhibits.dayId))
          .where(eq(exhibits.eventId, eventId));
        const authors = await db
          .select({ circleId: circleAuthors.circleId, ...authorColumns })
          .from(circleAuthors)
          .where(
            inArray(
              circleAuthors.circleId,
              rows.map((row) => row.circle.id),
            ),
          )
          .orderBy(asc(circleAuthors.position));
        const authorsOf = (circleId: string) =>
          authors.filter((author) => author.circleId === circleId).map(({ name, xHandle }) => ({ name, xHandle }));
        const bySpace = compareSpaces(event?.hallLabels ?? []);
        return c.json(
          (await withMenus(db, rows))
            .map(withSpace)
            .map((row) => hidePrivate(c.get("role"), row))
            .map((row) => ({ ...row, circle: { ...row.circle, authors: authorsOf(row.circle.id) } }))
            .toSorted(
              (a, b) =>
                a.date.localeCompare(b.date) || bySpace(a, b) || a.circle.name.localeCompare(b.circle.name, "ja"),
            ),
        );
      })
      .post("/:eventId/circles", validJson(createInput), async (c) => {
        const db = getDb();
        const eventId = c.req.param("eventId");
        const input = c.req.valid("json");
        if (input.exhibits.some((row) => row.id)) return c.json(INVALID, 400);
        try {
          await db.transaction((tx) => insertCircle(tx, eventId, input));
        } catch (error) {
          if (!(error instanceof BadReference)) throw error;
          return c.json(INVALID, 400);
        }
        // やり直しで前に作ったものが残っていても、同じ内容なら成功とする。
        const saved = await readCircle(db, eventId, input.id);
        if (!saved) return c.json(INVALID, 400);
        if (!isSame(saved, input)) {
          return c.json({ error: "このサークルは、別の内容で登録済みです" }, 409);
        }
        return c.json({ id: input.id }, 201);
      })
      .get("/:eventId/circles/:circleId", async (c) => {
        const circleId = z.uuid().safeParse(c.req.param("circleId"));
        const circle = circleId.success && (await readCircle(getDb(), c.req.param("eventId"), circleId.data));
        if (!circle) return c.json(NOT_FOUND, 404);
        return c.json({ ...circle, exhibits: circle.exhibits.map((row) => hidePrivate(c.get("role"), row)) });
      })
      .put("/:eventId/circles/:circleId", validJson(updateInput), async (c) => {
        const db = getDb();
        const eventId = c.req.param("eventId");
        const circleId = z.uuid().safeParse(c.req.param("circleId"));
        if (!circleId.success || !(await readCircle(db, eventId, circleId.data))) return c.json(NOT_FOUND, 404);
        const id = circleId.data;
        const { exhibits: rows, authors, version, ...values } = c.req.valid("json");
        const inCircle = and(eq(exhibits.circleId, id), eq(exhibits.eventId, eventId));
        try {
          await db.transaction(async (tx) => {
            const pattern = await lockEvent(tx, eventId, rows);
            const saved = await tx
              .update(circles)
              .set({ ...values, version: sql`${circles.version} + 1` })
              .where(and(eq(circles.id, id), eq(circles.version, version)))
              .returning({ id: circles.id });
            if (saved.length === 0) throw new Conflict();
            await saveAuthors(tx, id, authors);
            const keep = rows.flatMap((row) => row.id ?? []);
            // 先にロックし、確かめてから消すまでの間に頒布物などが足されるのを防ぐ。
            const removed = await tx
              .select({ id: exhibits.id })
              .from(exhibits)
              .where(and(inCircle, notInArray(exhibits.id, keep)))
              .for("update");
            const removedIds = removed.map((row) => row.id);
            const inUse =
              (await tx.$count(items, inArray(items.exhibitId, removedIds))) +
              (await tx.$count(menuImages, inArray(menuImages.exhibitId, removedIds)));
            if (inUse > 0) throw new ExhibitInUse();
            await tx.delete(exhibits).where(inArray(exhibits.id, removedIds));
            // 買いに行く日が変わるので、頼んだ相手にもう一度承諾してもらう。購入済のものは、そのまま残す。
            const before = await tx.select({ id: exhibits.id, dayId: exhibits.dayId }).from(exhibits).where(inCircle);
            const moved = before.filter(({ id, dayId }) => rows.some((row) => row.id === id && row.dayId !== dayId));
            await askAgain(
              tx,
              inArray(
                exhibits.id,
                moved.map(({ id }) => id),
              ),
              { keepBought: true },
            );
            for (const { id: exhibitId, dayId, spaceRaw, visitOrder, memo } of rows) {
              const columns = { dayId, visitOrder, memo, ...spaceColumns(spaceRaw, pattern) };
              if (!exhibitId) {
                await tx.insert(exhibits).values({ eventId, circleId: id, ...columns });
                continue;
              }
              const updated = await tx
                .update(exhibits)
                .set(columns)
                .where(and(inCircle, eq(exhibits.id, exhibitId)))
                .returning({ id: exhibits.id });
              if (updated.length === 0) throw new Conflict();
            }
          });
        } catch (error) {
          if (error instanceof BadReference) return c.json(INVALID, 400);
          if (error instanceof ExhibitInUse) {
            return c.json({ error: "外した配置に、頒布物かお品書きが登録されています" }, 422);
          }
          if (!(error instanceof Conflict)) throw error;
          return c.json({ error: "サークルがほかの端末で変わっています。開き直してください" }, 409);
        }
        return c.json({ id });
      })
      .delete("/:eventId/circles/:circleId", async (c) => {
        const circleId = z.uuid().safeParse(c.req.param("circleId"));
        if (!circleId.success) return c.json(NOT_FOUND, 404);
        const inCircle = and(eq(exhibits.circleId, circleId.data), eq(exhibits.eventId, c.req.param("eventId")));
        try {
          const deleted = await getDb().transaction(async (tx) => {
            // 先にロックし、確かめてから消すまでの間に頒布物が足されるのを防ぐ。
            await tx.select({ id: exhibits.id }).from(exhibits).where(inCircle).for("update");
            await refuseAccepted(tx, inCircle);
            const rows = await tx.delete(exhibits).where(inCircle).returning({ id: exhibits.id });
            await deleteUnused(tx, rows.length > 0 ? [circleId.data] : []);
            return rows.length > 0;
          });
          return deleted ? c.body(null, 204) : c.json(NOT_FOUND, 404);
        } catch (error) {
          if (!(error instanceof ErrandAccepted)) throw error;
          return c.json(ACCEPTED_ERROR, 422);
        }
      })
  );
}
