import { randomUUID } from "node:crypto";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { Hono } from "hono";
import * as z from "zod";
import { normalizeName } from "@/lib/normalize-name";
import type { EventEnv } from "./auth";
import { insertCircle, spaceColumns } from "./circles";
import type { Database } from "./db";
import {
  circleAuthors,
  circles,
  eventDays,
  events,
  eventTemplates,
  exhibits,
  images,
  items,
  menuImages,
  purchases,
} from "./db/schema";
import { eventRole } from "./event-access";
import { OWNER_BYTES_MAX } from "./image-rules";
import { copyImage, removeImage } from "./image-store";
import { ownerBytes } from "./images";
import { INVALID, validJson } from "./valid-json";

const copyInput = z.object({
  /** 取り込む元のイベントとサークル。 */
  fromEventId: z.uuid(),
  circleId: z.uuid(),
  /** 一緒に取り込む頒布物。 */
  itemIds: z.array(z.uuid()).max(1000),
});

const authorsOf = (db: Database, circleIds: string[]) =>
  db
    .select({ circleId: circleAuthors.circleId, name: circleAuthors.name, xHandle: circleAuthors.xHandle })
    .from(circleAuthors)
    .where(inArray(circleAuthors.circleId, circleIds))
    .orderBy(asc(circleAuthors.position));

const exhibitsOf = (db: Database, eventId: string) =>
  db
    .select({
      id: exhibits.id,
      circleId: exhibits.circleId,
      dayId: exhibits.dayId,
      spaceRaw: exhibits.spaceRaw,
      date: eventDays.date,
      name: circles.name,
      iconImageId: circles.iconImageId,
    })
    .from(exhibits)
    .innerJoin(eventDays, eq(eventDays.id, exhibits.dayId))
    .innerJoin(circles, eq(circles.id, exhibits.circleId))
    .where(eq(exhibits.eventId, eventId));

/** 自分のイベントにある同じサークル。X ID が合うものを先に、無ければ名前が同じものを選ぶ。 */
async function findSame(tx: Database, eventId: string, source: { circleId: string; name: string }) {
  const mine = await exhibitsOf(tx, eventId);
  const handles = (await authorsOf(tx, [source.circleId])).map(({ xHandle }) => xHandle.toLowerCase()).filter(Boolean);
  const authors = await authorsOf(tx, [...new Set(mine.map(({ circleId }) => circleId))]);
  const byHandle = authors.find(({ xHandle }) => handles.includes(xHandle.toLowerCase()));
  return byHandle?.circleId ?? mine.find(({ name }) => normalizeName(name) === normalizeName(source.name))?.circleId;
}

/** グループの人のサークルを、自分のイベントに取り込む。取り込む先の持ち主かどうかは、組み込む側(eventRoutes)が先に確かめる。 */
export function copyRoutes(getDb: () => Database, imageDir: () => string | undefined) {
  return (
    new Hono<EventEnv>()
      /**
       * 同じ日付の開催日に、配置・頒布物・画像を写す。数量や優先度、メモは写さず、買うかどうかは自分で決める。
       * すでに同じサークルや頒布物があれば、足りないものだけを足す。何度送っても増えない。
       */
      .post("/:eventId/copies", validJson(copyInput), async (c) => {
        const db = getDb();
        const dir = imageDir();
        const eventId = c.req.param("eventId");
        const userId = c.get("user").id;
        const { fromEventId, circleId: fromCircleId, itemIds } = c.req.valid("json");
        if (fromEventId === eventId) return c.json(INVALID, 400);
        if (!(await eventRole(db, fromEventId, userId))) return c.json({ error: "イベントが見つかりません" }, 404);

        /** 書いたファイル。保存に失敗したら消す。 */
        const written: string[] = [];
        try {
          const result = await db.transaction(async (tx) => {
            // 先にロックし、続けて押されても同じサークルが2つできないようにする。
            const [event] = await tx
              .select({ spacePattern: eventTemplates.spacePattern })
              .from(events)
              .innerJoin(eventTemplates, eq(eventTemplates.id, events.templateId))
              .where(eq(events.id, eventId))
              .for("update", { of: events });
            const source = (await exhibitsOf(tx, fromEventId)).filter(({ circleId }) => circleId === fromCircleId);
            if (!event || source.length === 0) return "missing";
            const days = await tx
              .select({ id: eventDays.id, date: eventDays.date })
              .from(eventDays)
              .where(eq(eventDays.eventId, eventId));
            const pairs = source.flatMap((from) => {
              const day = days.find(({ date }) => date === from.date);
              return day ? [{ from, dayId: day.id }] : [];
            });
            if (pairs.length === 0) return "no-day";

            let left = OWNER_BYTES_MAX - (await ownerBytes(tx, eventId));
            let skippedImages = 0;
            const now = Date.now();
            let copied = 0;
            /** 画像を写し、新しい ID を返す。写せなくても、リストの取り込みは続ける。 */
            const copy = async (imageId: string) => {
              const [image] = await tx
                .select({ type: images.type, bytes: images.bytes })
                .from(images)
                .where(and(eq(images.id, imageId), eq(images.eventId, fromEventId)));
              const id = randomUUID();
              if (dir) written.push(id);
              const done =
                dir && image && image.bytes <= left && (await copyImage(dir, { eventId: fromEventId, imageId }, { eventId, imageId: id }));
              if (!image || !done) {
                skippedImages += 1;
                return null;
              }
              left -= image.bytes;
              // 登録した順に並べるので、元の順になるよう時刻をずらす。
              await tx.insert(images).values({ id, eventId, ...image, createdAt: new Date(now + copied++) });
              return id;
            };

            const [{ name, iconImageId }] = source;
            let circleId = await findSame(tx, eventId, { circleId: fromCircleId, name });
            if (!circleId) {
              circleId = randomUUID();
              const authors = await authorsOf(tx, [fromCircleId]);
              await insertCircle(tx, eventId, {
                id: circleId,
                name,
                authors: authors.map(({ name, xHandle }) => ({ name, xHandle })),
                exhibits: pairs.map(({ from, dayId }) => ({ dayId, spaceRaw: from.spaceRaw, visitOrder: null, memo: "" })),
              });
            } else {
              const known = (await exhibitsOf(tx, eventId)).filter((row) => row.circleId === circleId);
              const added = pairs.filter(({ dayId }) => !known.some((row) => row.dayId === dayId));
              if (added.length > 0) {
                await tx.insert(exhibits).values(
                  added.map(({ from, dayId }) => ({
                    eventId,
                    circleId: circleId!,
                    dayId,
                    ...spaceColumns(from.spaceRaw, event.spacePattern),
                  })),
                );
                await tx
                  .update(circles)
                  .set({ version: sql`${circles.version} + 1` })
                  .where(eq(circles.id, circleId));
              }
            }

            const mine = (await exhibitsOf(tx, eventId)).filter((row) => row.circleId === circleId);
            if (iconImageId && !mine[0].iconImageId) {
              const id = await copy(iconImageId);
              if (id) await tx.update(circles).set({ iconImageId: id }).where(eq(circles.id, circleId));
            }
            let added = 0;
            for (const { from, dayId } of pairs) {
              const exhibitId = mine.find((row) => row.dayId === dayId)!.id;
              // 自分で付けたお品書きがあれば、同じものが重ならないよう写さない。
              if ((await tx.$count(menuImages, eq(menuImages.exhibitId, exhibitId))) === 0) {
                const menus = await tx
                  .select({ id: images.id })
                  .from(menuImages)
                  .innerJoin(images, eq(images.id, menuImages.imageId))
                  .where(eq(menuImages.exhibitId, from.id))
                  .orderBy(asc(images.createdAt), asc(images.id));
                for (const menu of menus) {
                  const imageId = await copy(menu.id);
                  if (imageId) await tx.insert(menuImages).values({ imageId, exhibitId });
                }
              }
              const titles = await tx.select({ title: items.title }).from(items).where(eq(items.exhibitId, exhibitId));
              const known = new Set(titles.map(({ title }) => normalizeName(title)));
              const wanted = await tx
                .select({ title: items.title, kind: items.kind, price: items.price, imageId: items.imageId })
                .from(items)
                .where(and(eq(items.exhibitId, from.id), inArray(items.id, itemIds)))
                .orderBy(asc(items.createdAt), asc(items.id));
              for (const { imageId, ...item } of wanted) {
                if (known.has(normalizeName(item.title))) continue;
                known.add(normalizeName(item.title));
                const id = randomUUID();
                await tx.insert(items).values({
                  id,
                  exhibitId,
                  ...item,
                  imageId: imageId && (await copy(imageId)),
                  createdAt: new Date(now + added++),
                });
                await tx.insert(purchases).values({ id: randomUUID(), itemId: id, assigneeId: userId, qty: 1, priority: "want" });
              }
            }
            return { id: circleId, items: added, skippedDays: source.length - pairs.length, skippedImages };
          });
          if (result === "missing") return c.json({ error: "サークルが見つかりません" }, 404);
          if (result === "no-day") return c.json({ error: "自分のイベントに、同じ日付の開催日がありません" }, 422);
          return c.json(result);
        } catch (error) {
          if (dir) for (const id of written) await removeImage(dir, eventId, id);
          throw error;
        }
      })
  );
}
