import { and, asc, eq, inArray, isNull, or } from "drizzle-orm";
import { Hono } from "hono";
import * as z from "zod";
import type { UserEnv } from "./auth";
import type { Database } from "./db";
import { eventDays, exhibits, mapPages, maps, pins } from "./db/schema";
import { MAP_NAME_MAX, MAP_PAGES_MAX } from "./map-rules";
import { INVALID, validJson } from "./valid-json";

/** 登録したあとも変えられるもの。 */
const updateInput = z.object({
  name: z.string().trim().min(1).max(MAP_NAME_MAX),
  /** null は全日共通。 */
  dayId: z.uuid().nullable(),
});
const createInput = updateInput.extend({
  id: z.uuid(),
  pageCount: z.int().min(1).max(MAP_PAGES_MAX),
});
const position = z.object({ x: z.number().min(0).max(1), y: z.number().min(0).max(1) });

const MAP_NOT_FOUND = { error: "マップが見つかりません" };
const PIN_NOT_FOUND = { error: "ピンを置くマップかサークルが見つかりません" };

/** マップを開催日ごとに分けているなら、その日の配置だけをピンにできる。 */
const sameDay = or(isNull(maps.dayId), eq(maps.dayId, exhibits.dayId));

/** 開催日がこのイベントのものか確かめる。保存が終わるまでの間に、その日が消されないようにもする。 */
async function lockDay(tx: Database, eventId: string, dayId: string | null) {
  if (dayId === null) return true;
  const [day] = await tx
    .select({ id: eventDays.id })
    .from(eventDays)
    .where(and(eq(eventDays.id, dayId), eq(eventDays.eventId, eventId)))
    .for("share");
  return day !== undefined;
}

/** 会場マップとピン。開いてよいかどうかは、組み込む側(eventRoutes)が先に確かめる。 */
export function mapRoutes(getDb: () => Database) {
  return (
    new Hono<UserEnv>()
      /** 登録した順に、ページとピンも付けて返す。 */
      .get("/:eventId/maps", async (c) => {
        const db = getDb();
        const rows = await db
          .select({ id: maps.id, name: maps.name, dayId: maps.dayId, pageCount: maps.pageCount })
          .from(maps)
          .where(eq(maps.eventId, c.req.param("eventId")))
          .orderBy(asc(maps.createdAt), asc(maps.id));
        const mapIds = rows.map(({ id }) => id);
        const pages = await db
          .select({
            mapId: mapPages.mapId,
            imageId: mapPages.imageId,
            pageNo: mapPages.pageNo,
            width: mapPages.width,
            height: mapPages.height,
          })
          .from(mapPages)
          .where(inArray(mapPages.mapId, mapIds))
          .orderBy(asc(mapPages.pageNo));
        // 配置の開催日をあとから変えると、マップの日と合わなくなることがあるので、ここでも確かめる。
        const placed = await db
          .select({ pageId: pins.pageId, exhibitId: pins.exhibitId, x: pins.x, y: pins.y })
          .from(pins)
          .innerJoin(mapPages, eq(mapPages.imageId, pins.pageId))
          .innerJoin(maps, eq(maps.id, mapPages.mapId))
          .innerJoin(exhibits, eq(exhibits.id, pins.exhibitId))
          .where(and(inArray(maps.id, mapIds), sameDay));
        return c.json(
          rows.map((map) => ({
            ...map,
            pages: pages
              .filter(({ mapId }) => mapId === map.id)
              .map(({ imageId, pageNo, width, height }) => ({
                imageId,
                pageNo,
                width,
                height,
                pins: placed
                  .filter(({ pageId }) => pageId === imageId)
                  .map(({ exhibitId, x, y }) => ({ exhibitId, x, y })),
              })),
          })),
        );
      })
      /** マップを作る。ページの画像は、このあと画像の API(kind=map)で1枚ずつ送る。 */
      .post("/:eventId/maps", validJson(createInput), async (c) => {
        const eventId = c.req.param("eventId");
        const input = c.req.valid("json");
        const saved = await getDb().transaction(async (tx) => {
          if (!(await lockDay(tx, eventId, input.dayId))) return null;
          await tx
            .insert(maps)
            .values({ ...input, eventId })
            .onConflictDoNothing({ target: maps.id });
          const [map] = await tx
            .select({ name: maps.name, dayId: maps.dayId, pageCount: maps.pageCount })
            .from(maps)
            .where(and(eq(maps.id, input.id), eq(maps.eventId, eventId)));
          return map ?? null;
        });
        if (!saved) return c.json(INVALID, 400);
        // やり直しで前に作ったものが残っていても、同じ内容なら成功とする。
        if (saved.name !== input.name || saved.dayId !== input.dayId || saved.pageCount !== input.pageCount) {
          return c.json({ error: "このマップは、別の内容で登録済みです" }, 409);
        }
        return c.json({ id: input.id }, 201);
      })
      /**
       * 名前と開催日を変える。ピンは消さない。
       * 日が合わなくなったピンは一覧に出ないだけで、開催日を戻せばまた出る。
       */
      .put("/:eventId/maps/:mapId", validJson(updateInput), async (c) => {
        const eventId = c.req.param("eventId");
        const mapId = z.uuid().safeParse(c.req.param("mapId"));
        if (!mapId.success) return c.json(MAP_NOT_FOUND, 404);
        const input = c.req.valid("json");
        const saved = await getDb().transaction(async (tx) => {
          if (!(await lockDay(tx, eventId, input.dayId))) return null;
          return tx
            .update(maps)
            .set(input)
            .where(and(eq(maps.id, mapId.data), eq(maps.eventId, eventId)))
            .returning({ id: maps.id });
        });
        if (!saved) return c.json(INVALID, 400);
        return saved.length > 0 ? c.json({ id: mapId.data }) : c.json(MAP_NOT_FOUND, 404);
      })
      /** ページの画像は、組み込む側が削除のあとに片付ける。 */
      .delete("/:eventId/maps/:mapId", async (c) => {
        const mapId = z.uuid().safeParse(c.req.param("mapId"));
        if (!mapId.success) return c.json(MAP_NOT_FOUND, 404);
        const deleted = await getDb()
          .delete(maps)
          .where(and(eq(maps.id, mapId.data), eq(maps.eventId, c.req.param("eventId"))))
          .returning({ id: maps.id });
        return deleted.length > 0 ? c.body(null, 204) : c.json(MAP_NOT_FOUND, 404);
      })
      /** ピンを置く。同じページに置いてあれば動かす。 */
      .put("/:eventId/pins/:pageId/:exhibitId", validJson(position), async (c) => {
        const db = getDb();
        const eventId = c.req.param("eventId");
        const pageId = z.uuid().safeParse(c.req.param("pageId"));
        const exhibitId = z.uuid().safeParse(c.req.param("exhibitId"));
        if (!pageId.success || !exhibitId.success) return c.json(PIN_NOT_FOUND, 404);
        const at = c.req.valid("json");
        const found = await db.transaction(async (tx) => {
          const [pair] = await tx
            .select({ pageId: mapPages.imageId, exhibitId: exhibits.id })
            .from(mapPages)
            .innerJoin(maps, eq(maps.id, mapPages.mapId))
            .innerJoin(exhibits, and(eq(exhibits.eventId, maps.eventId), sameDay))
            .where(and(eq(maps.eventId, eventId), eq(mapPages.imageId, pageId.data), eq(exhibits.id, exhibitId.data)))
            .for("share");
          if (!pair) return false;
          await tx
            .insert(pins)
            .values({ ...pair, ...at })
            .onConflictDoUpdate({ target: [pins.pageId, pins.exhibitId], set: at });
          return true;
        });
        return found ? c.json({ id: exhibitId.data }) : c.json(PIN_NOT_FOUND, 404);
      })
      .delete("/:eventId/pins/:pageId/:exhibitId", async (c) => {
        const db = getDb();
        const pageId = z.uuid().safeParse(c.req.param("pageId"));
        const exhibitId = z.uuid().safeParse(c.req.param("exhibitId"));
        if (!pageId.success || !exhibitId.success) return c.json(PIN_NOT_FOUND, 404);
        const inEvent = db
          .select({ id: exhibits.id })
          .from(exhibits)
          .where(eq(exhibits.eventId, c.req.param("eventId")));
        const deleted = await db
          .delete(pins)
          .where(
            and(eq(pins.pageId, pageId.data), eq(pins.exhibitId, exhibitId.data), inArray(pins.exhibitId, inEvent)),
          )
          .returning({ id: pins.exhibitId });
        return deleted.length > 0 ? c.body(null, 204) : c.json(PIN_NOT_FOUND, 404);
      })
  );
}
