import { and, count, desc, eq, inArray, ne, or, sql } from "drizzle-orm";
import { Hono } from "hono";
import * as z from "zod";
import { parsePost } from "@/lib/parser/post";
import { parsePostUrl } from "@/lib/parser/post-url";
import type { UserEnv } from "./auth";
import { AUTHORS_MAX, CIRCLE_NAME_MAX, SPACE_MAX } from "./circle-rules";
import { authorInput, BadReference, Conflict, insertCircle, lockEvent, spaceColumns } from "./circles";
import type { Database } from "./db";
import { agentRuns, circleAuthors, circles, eventDays, events, eventTemplates, exhibits, items, purchases } from "./db/schema";
import { DAYS_MAX } from "./event-rules";
import { IMPORT_ITEMS_MAX, type ImportedPost, POST_TEXT_MAX, POST_URL_MAX } from "./import-rules";
import { PRICE_MAX } from "./item-rules";
import type { fetchPost } from "./oembed";
import { itemFields } from "./purchases";
import { INVALID, validJson } from "./valid-json";

const createInput = z.object({
  id: z.uuid(),
  /** どちらも空なら、画像だけの取り込み。 */
  url: z.string().trim().max(POST_URL_MAX),
  text: z.string().trim().max(POST_TEXT_MAX),
});

const isUnique = (values: string[]) => new Set(values).size === values.length;

const confirmInput = z
  .object({
    circle: z.discriminatedUnion("kind", [
      z.object({
        kind: z.literal("new"),
        id: z.uuid(),
        name: z.string().trim().min(1).max(CIRCLE_NAME_MAX),
        author: authorInput.nullable(),
      }),
      z.object({
        kind: z.literal("existing"),
        id: z.uuid(),
        /** 画面に出していたサークルのもの。 */
        version: z.int(),
        /** 著者として足す投稿者。 */
        author: authorInput.nullable(),
      }),
    ]),
    /** 開催日ごとのスペース番号。登録済みのサークルでは、空ならいまの番号を残す。 */
    places: z
      .array(z.object({ dayId: z.uuid(), spaceRaw: z.string().trim().max(SPACE_MAX) }))
      .min(1)
      .max(DAYS_MAX)
      .refine((rows) => isUnique(rows.map((row) => row.dayId))),
    /** 新しく足す頒布物。 */
    items: z
      .array(z.object({ id: z.uuid(), purchaseId: z.uuid(), dayId: z.uuid(), ...itemFields }))
      .max(IMPORT_ITEMS_MAX),
    /** 登録済みの頒布物の、変わった価格。 */
    prices: z
      .array(z.object({ itemId: z.uuid(), version: z.int(), price: z.int().min(0).max(PRICE_MAX).nullable() }))
      .max(1000)
      .refine((rows) => isUnique(rows.map((row) => row.itemId))),
  })
  .refine(({ circle, prices }) => circle.kind === "existing" || prices.length === 0);
type ConfirmInput = z.infer<typeof confirmInput>;

const NOT_FOUND = { error: "下書きが見つかりません" };

/** 登録済みのサークルに、配置と著者を足す。取り込みで触れないところ(巡回順やメモなど)は変えない。 */
async function mergeCircle(
  tx: Database,
  eventId: string,
  { id, version, author }: Extract<ConfirmInput["circle"], { kind: "existing" }>,
  places: ConfirmInput["places"],
) {
  const pattern = await lockEvent(tx, eventId, places);
  const inCircle = and(eq(exhibits.circleId, id), eq(exhibits.eventId, eventId));
  const updated = await tx
    .update(circles)
    .set({ version: sql`${circles.version} + 1` })
    .where(
      and(
        eq(circles.id, id),
        eq(circles.version, version),
        inArray(circles.id, tx.select({ id: exhibits.circleId }).from(exhibits).where(inCircle)),
      ),
    )
    .returning({ id: circles.id });
  if (updated.length === 0) throw new Conflict();

  if (author) {
    const [{ total }] = await tx.select({ total: count() }).from(circleAuthors).where(eq(circleAuthors.circleId, id));
    if (total >= AUTHORS_MAX) throw new BadReference();
    // 著者は 0 から続けて並んでいる。
    await tx.insert(circleAuthors).values({ circleId: id, position: total, ...author });
  }

  const saved = await tx.select({ id: exhibits.id, dayId: exhibits.dayId }).from(exhibits).where(inCircle);
  for (const { dayId, spaceRaw } of places) {
    const exhibit = saved.find((row) => row.dayId === dayId);
    if (!exhibit) {
      await tx.insert(exhibits).values({ eventId, circleId: id, dayId, ...spaceColumns(spaceRaw, pattern) });
    } else if (spaceRaw) {
      await tx.update(exhibits).set(spaceColumns(spaceRaw, pattern)).where(eq(exhibits.id, exhibit.id));
    }
  }
}

/** お品書きの取り込み。開いてよいかどうかは、組み込む側(eventRoutes)が先に確かめる。 */
export function importRoutes(getDb: () => Database, readPost: typeof fetchPost) {
  /** 下書きは、取り込んだ人だけに見せる。 */
  const isMine = (eventId: string, userId: string, id: string) =>
    and(eq(agentRuns.id, id), eq(agentRuns.eventId, eventId), eq(agentRuns.userId, userId));

  /** 下書きと、いまのイベントに合わせて読み取った結果。 */
  const readDraft = async (eventId: string, userId: string, id: string) => {
    const db = getDb();
    const [run] = await db
      .select({ id: agentRuns.id, url: agentRuns.inputUrl, post: agentRuns.output })
      .from(agentRuns)
      .where(and(isMine(eventId, userId, id), eq(agentRuns.status, "draft")));
    const [event] = await db
      .select({
        name: events.name,
        template: {
          spacePattern: eventTemplates.spacePattern,
          hallLabels: eventTemplates.hallLabels,
          hasAbSide: eventTemplates.hasAbSide,
        },
      })
      .from(events)
      .innerJoin(eventTemplates, eq(eventTemplates.id, events.templateId))
      .where(eq(events.id, eventId));
    if (!run || !event) return null;
    const days = await db.select({ date: eventDays.date }).from(eventDays).where(eq(eventDays.eventId, eventId));
    return { ...run, parsed: parsePost(run.post, { ...event, dates: days.map(({ date }) => date) }) };
  };

  return (
    new Hono<UserEnv>()
      /** 確定していない下書き。画像だけのものは、開き直しても何も残っていないので出さない。 */
      .get("/:eventId/imports", async (c) => {
        const rows = await getDb()
          .select({ id: agentRuns.id, post: agentRuns.output, createdAt: agentRuns.createdAt })
          .from(agentRuns)
          .where(
            and(
              eq(agentRuns.eventId, c.req.param("eventId")),
              eq(agentRuns.userId, c.get("user").id),
              eq(agentRuns.status, "draft"),
              or(ne(agentRuns.inputUrl, ""), ne(agentRuns.inputText, "")),
            ),
          )
          .orderBy(desc(agentRuns.createdAt));
        return c.json(
          rows.map(({ id, post, createdAt }) => ({
            id,
            authorName: post.authorName || (post.xHandle && `@${post.xHandle}`),
            text: post.text.slice(0, 100),
            createdAt,
          })),
        );
      })
      /** ポストを読んで下書きを作る。本文が貼ってあればそれを使い、URL からは投稿者だけを補う。 */
      .post("/:eventId/imports", validJson(createInput), async (c) => {
        const eventId = c.req.param("eventId");
        const userId = c.get("user").id;
        const { id, url, text } = c.req.valid("json");
        // 応答が届かずにやり直したとき。
        const existing = await readDraft(eventId, userId, id);
        if (existing) return c.json(existing, 201);

        const postUrl = url ? parsePostUrl(url) : null;
        if (url && !postUrl) {
          return c.json({ error: "ポストのURLを読み取れません。「https://x.com/…/status/…」の形で貼ってください" }, 400);
        }
        let post: ImportedPost = { text, authorName: "", xHandle: postUrl?.handle ?? "", truncated: false };
        if (postUrl) {
          const fetched = await readPost(postUrl.url);
          if (typeof fetched !== "string") post = text ? { ...fetched, text, truncated: false } : fetched;
          else if (!text) {
            const reason =
              fetched === "missing" ? "ポストが見つからないか、公開されていません" : "Xからポストを読めませんでした";
            return c.json({ error: `${reason}。ポストの本文をコピーして、下の欄に貼り付けてください` }, 422);
          }
        }
        await getDb()
          .insert(agentRuns)
          .values({ id, eventId, userId, inputUrl: postUrl?.url ?? "", inputText: text, output: post })
          .onConflictDoNothing({ target: agentRuns.id });
        const draft = await readDraft(eventId, userId, id);
        return draft ? c.json(draft, 201) : c.json(INVALID, 400);
      })
      .get("/:eventId/imports/:importId", async (c) => {
        const id = z.uuid().safeParse(c.req.param("importId"));
        const draft = id.success && (await readDraft(c.req.param("eventId"), c.get("user").id, id.data));
        return draft ? c.json(draft) : c.json(NOT_FOUND, 404);
      })
      /**
       * 確認した内容を、サークル・配置・頒布物にまとめて保存する。途中で失敗したら、何も保存しない。
       * 確定済みなら保存せず、前に保存したものを already: true で返す。
       */
      .post("/:eventId/imports/:importId/confirm", validJson(confirmInput), async (c) => {
        const db = getDb();
        const eventId = c.req.param("eventId");
        const userId = c.get("user").id;
        const id = z.uuid().safeParse(c.req.param("importId"));
        if (!id.success) return c.json(NOT_FOUND, 404);
        const { circle, places, items: newItems, prices } = c.req.valid("json");
        const exhibitsOf = (tx: Database, circleId: string) =>
          tx
            .select({ id: exhibits.id, dayId: exhibits.dayId })
            .from(exhibits)
            .where(and(eq(exhibits.circleId, circleId), eq(exhibits.eventId, eventId)));
        try {
          const result = await db.transaction(async (tx) => {
            // 2回続けて押されても、1回だけ保存する。
            const [run] = await tx
              .select({ status: agentRuns.status, circleId: agentRuns.circleId })
              .from(agentRuns)
              .where(isMine(eventId, userId, id.data))
              .for("update");
            if (!run) return null;
            if (run.status === "confirmed") {
              if (!run.circleId) return null;
              return { id: run.circleId, exhibits: await exhibitsOf(tx, run.circleId), already: true };
            }

            if (circle.kind === "existing") await mergeCircle(tx, eventId, circle, places);
            else {
              const created = await insertCircle(tx, eventId, {
                id: circle.id,
                name: circle.name,
                authors: circle.author ? [circle.author] : [],
                exhibits: places.map((place) => ({ ...place, visitOrder: null, memo: "" })),
              });
              if (!created) throw new BadReference();
            }

            const saved = await exhibitsOf(tx, circle.id);
            const now = Date.now();
            for (const [index, { id: itemId, purchaseId, dayId, title, kind, price, qty, priority }] of newItems.entries()) {
              const exhibit = saved.find((row) => row.dayId === dayId);
              if (!exhibit) throw new BadReference();
              // 登録した順に並べるので、入力した順になるよう時刻をずらす。
              const createdItem = await tx
                .insert(items)
                .values({ id: itemId, exhibitId: exhibit.id, title, kind, price, createdAt: new Date(now + index) })
                .onConflictDoNothing({ target: items.id })
                .returning({ id: items.id });
              const planned = await tx
                .insert(purchases)
                .values({ id: purchaseId, itemId, assigneeId: userId, qty, priority })
                .onConflictDoNothing({ target: purchases.id })
                .returning({ id: purchases.id });
              if (createdItem.length === 0 || planned.length === 0) throw new BadReference();
            }
            for (const { itemId, version, price } of prices) {
              const updated = await tx
                .update(items)
                .set({ price, version: sql`${items.version} + 1` })
                .where(
                  and(
                    eq(items.id, itemId),
                    eq(items.version, version),
                    inArray(
                      items.exhibitId,
                      saved.map((row) => row.id),
                    ),
                  ),
                )
                .returning({ id: items.id });
              if (updated.length === 0) throw new Conflict();
            }
            await tx
              .update(agentRuns)
              .set({ status: "confirmed", circleId: circle.id })
              .where(eq(agentRuns.id, id.data));
            return { id: circle.id, exhibits: saved, already: false };
          });
          return result ? c.json(result) : c.json(NOT_FOUND, 404);
        } catch (error) {
          if (error instanceof BadReference) return c.json(INVALID, 400);
          if (!(error instanceof Conflict)) throw error;
          return c.json(
            { error: "サークルか頒布物が、ほかの端末で変わっています。いまの登録を読み直したので、確かめてからもう一度押してください" },
            409,
          );
        }
      })
      .delete("/:eventId/imports/:importId", async (c) => {
        const id = z.uuid().safeParse(c.req.param("importId"));
        if (!id.success) return c.json(NOT_FOUND, 404);
        const deleted = await getDb()
          .delete(agentRuns)
          .where(and(isMine(c.req.param("eventId"), c.get("user").id, id.data), eq(agentRuns.status, "draft")))
          .returning({ id: agentRuns.id });
        return deleted.length > 0 ? c.body(null, 204) : c.json(NOT_FOUND, 404);
      })
  );
}
