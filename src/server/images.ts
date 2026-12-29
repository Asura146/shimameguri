import { zValidator } from "@hono/zod-validator";
import { and, eq, inArray, sum } from "drizzle-orm";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import * as z from "zod";
import type { UserEnv } from "./auth";
import type { Database } from "./db";
import { circles, events, exhibits, images, items, mapPages, maps, menuImages, purchases } from "./db/schema";
import { IMAGE_BYTES_MAX, IMAGE_KINDS, IMAGE_MB_MAX, IMAGE_SIZES, MENUS_MAX, OWNER_BYTES_MAX } from "./image-rules";
import { convertImage, readImage, removeImage, type StoredImage, sweepImages, writeImage } from "./image-store";
import { MAP_PAGES_MAX } from "./map-rules";
import { INVALID } from "./valid-json";

const target = z
  .object({
    kind: z.enum(IMAGE_KINDS),
    targetId: z.uuid(),
    /** 会場マップの何ページ目か。会場マップだけで使い、必ず要る。 */
    pageNo: z.coerce.number().int().min(1).max(MAP_PAGES_MAX).optional(),
  })
  .refine(({ kind, pageNo }) => (kind === "map") === (pageNo !== undefined));

const NOT_FOUND = { error: "画像が見つかりません" };
const NO_STORAGE = { error: "画像の保存先が決まっていません" };

/** 付ける先が、このイベントに無い。保存を取り消すために投げる。 */
class TargetMissing extends Error {}
class TooManyMenus extends Error {}

/** 付ける先がこのイベントのものか確かめ、画像を付ける。 */
async function attach(
  tx: Database,
  eventId: string,
  { kind, targetId, pageNo }: z.infer<typeof target>,
  imageId: string,
  { width, height }: StoredImage,
) {
  const inEvent = tx.select({ id: exhibits.id }).from(exhibits).where(eq(exhibits.eventId, eventId));
  if (kind === "menu") {
    // 行をロックし、同時に送られても枚数の上限を超えないようにする。
    const [exhibit] = await tx
      .select({ id: exhibits.id })
      .from(exhibits)
      .where(and(eq(exhibits.id, targetId), eq(exhibits.eventId, eventId)))
      .for("update");
    if (!exhibit) throw new TargetMissing();
    if ((await tx.$count(menuImages, eq(menuImages.exhibitId, targetId))) >= MENUS_MAX) throw new TooManyMenus();
    await tx.insert(menuImages).values({ imageId, exhibitId: targetId });
    return;
  }
  if (kind === "map") {
    const [map] = await tx
      .select({ pageCount: maps.pageCount })
      .from(maps)
      .where(and(eq(maps.id, targetId), eq(maps.eventId, eventId)))
      .for("share");
    if (!map || !pageNo || pageNo > map.pageCount) throw new TargetMissing();
    // ピンが付いているかもしれないので、登録済みのページは入れ替えない。
    const added = await tx
      .insert(mapPages)
      .values({ imageId, mapId: targetId, pageNo, width, height })
      .onConflictDoNothing({ target: [mapPages.mapId, mapPages.pageNo] })
      .returning({ id: mapPages.imageId });
    if (added.length === 0) throw new TargetMissing();
    return;
  }
  const attached =
    kind === "icon"
      ? await tx
          .update(circles)
          .set({ iconImageId: imageId })
          .where(
            and(
              eq(circles.id, targetId),
              inArray(
                circles.id,
                tx.select({ id: exhibits.circleId }).from(exhibits).where(eq(exhibits.eventId, eventId)),
              ),
            ),
          )
          .returning({ id: circles.id })
      : kind === "item"
        ? await tx
            .update(items)
            .set({ imageId })
            .where(and(eq(items.id, targetId), inArray(items.exhibitId, inEvent)))
            .returning({ id: items.id })
        : await tx
            .update(purchases)
            .set({ imageId })
            .where(and(eq(purchases.id, targetId), eq(purchases.eventId, eventId), eq(purchases.source, "impulse")))
            .returning({ id: purchases.id });
  if (attached.length === 0) throw new TargetMissing();
}

/** イベントの持ち主が、作ったイベント全部で使っている量。 */
export async function ownerBytes(db: Database, eventId: string) {
  const owner = db.select({ id: events.ownerId }).from(events).where(eq(events.id, eventId));
  const [{ total }] = await db
    .select({ total: sum(images.bytes) })
    .from(images)
    .innerJoin(events, eq(events.id, images.eventId))
    .where(inArray(events.ownerId, owner));
  return Number(total ?? 0);
}

/** 画像。開いてよいかどうかは、組み込む側(eventRoutes)が先に確かめる。 */
export function imageRoutes(getDb: () => Database, imageDir: () => string | undefined) {
  const find = async (eventId: string, imageId: string) => {
    const id = z.uuid().safeParse(imageId);
    if (!id.success) return undefined;
    const [image] = await getDb()
      .select({ id: images.id, type: images.type })
      .from(images)
      .where(and(eq(images.id, id.data), eq(images.eventId, eventId)));
    return image;
  };

  return (
    new Hono<UserEnv>()
      /**
       * 画像を保存して、サークルや頒布物に付ける。中身はそのまま本文で送る。
       * お品書きは足し、ほかは前の画像と入れ替える。同じ ID で送り直しても1回だけ保存する。
       */
      .put(
        "/:eventId/images/:imageId",
        zValidator("query", target, (result, c) => {
          if (!result.success) return c.json(INVALID, 400);
        }),
        bodyLimit({
          maxSize: IMAGE_BYTES_MAX,
          onError: (c) => c.json({ error: `画像は1枚${IMAGE_MB_MAX}MBまでです` }, 413),
        }),
        async (c) => {
          const db = getDb();
          const dir = imageDir();
          if (!dir) return c.json(NO_STORAGE, 503);
          const eventId = c.req.param("eventId");
          const id = z.uuid().safeParse(c.req.param("imageId"));
          if (!id.success) return c.json(INVALID, 400);
          const imageId = id.data;
          if (await find(eventId, imageId)) return c.json({ id: imageId });

          const to = c.req.valid("query");
          const image = await convertImage(Buffer.from(await c.req.arrayBuffer()), to.kind);
          if (!image) return c.json({ error: "画像を読めません。JPEG・PNG・WebP の画像を選んでください" }, 400);
          const bytes = image.full.length + image.thumb.length;
          if ((await ownerBytes(db, eventId)) + bytes > OWNER_BYTES_MAX) {
            return c.json({ error: "保存できる画像の量を超えます。使わない画像かイベントを削除してください" }, 413);
          }

          await writeImage(dir, eventId, imageId, image);
          try {
            await db.transaction(async (tx) => {
              const created = await tx
                .insert(images)
                .values({ id: imageId, eventId, type: image.type, bytes })
                .onConflictDoNothing({ target: images.id })
                .returning({ id: images.id });
              if (created.length > 0) await attach(tx, eventId, to, imageId, image);
            });
          } catch (error) {
            // 同時に届いた送り直しのほうが成功していたら、そのファイルは消さない。
            if (!(await find(eventId, imageId))) await removeImage(dir, eventId, imageId);
            if (error instanceof TooManyMenus) {
              return c.json({ error: `お品書きは、1つの配置に${MENUS_MAX}枚までです` }, 400);
            }
            if (!(error instanceof TargetMissing)) throw error;
            return c.json({ error: "画像を付ける先が見つかりません" }, 404);
          }
          // ほかのイベントで使われている ID だった。
          if (!(await find(eventId, imageId))) {
            await removeImage(dir, eventId, imageId);
            return c.json(INVALID, 400);
          }
          // 入れ替えた前の画像を消す。
          await sweepImages(db, dir, eventId);
          return c.json({ id: imageId });
        },
      )
      .get("/:eventId/images/:imageId/:size", async (c) => {
        const dir = imageDir();
        const size = z.enum(IMAGE_SIZES).safeParse(c.req.param("size"));
        const eventId = c.req.param("eventId");
        const image = dir && size.success ? await find(eventId, c.req.param("imageId")) : undefined;
        const body = dir && size.success && image ? await readImage(dir, eventId, image.id, size.data) : null;
        if (!image || !body) return c.json(NOT_FOUND, 404);
        // Cache-Control は、ほかの API と同じく app.ts が付ける。
        return c.body(new Uint8Array(body), 200, {
          "Content-Type": size.data === "thumb" ? "image/webp" : image.type,
          "X-Content-Type-Options": "nosniff",
        });
      })
      .delete("/:eventId/images/:imageId", async (c) => {
        const eventId = c.req.param("eventId");
        const image = await find(eventId, c.req.param("imageId"));
        if (!image) return c.json(NOT_FOUND, 404);
        await getDb().delete(images).where(eq(images.id, image.id));
        const dir = imageDir();
        if (dir) await removeImage(dir, eventId, image.id);
        return c.body(null, 204);
      })
  );
}
