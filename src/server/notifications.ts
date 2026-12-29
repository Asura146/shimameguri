import { and, asc, eq, gt, inArray, ne } from "drizzle-orm";
import { Hono } from "hono";
import * as z from "zod";
import type { UserEnv } from "./auth";
import type { Database } from "./db";
import { circles, events, exhibits, items, pushSubscriptions, sessions } from "./db/schema";
import { isPushEndpoint } from "./push-hosts";
import { pushKeys, type SendPush } from "./push";
import type { PurchaseState } from "./record-rules";
import { validJson } from "./valid-json";

/** 端末(Service Worker)に送る内容。同じ tag の通知は、新しいものに置き換わる。 */
export type PushMessage = { title: string; body: string; url: string; tag: string };

/** 決まった長さの鍵。長さが違うと、送るときに暗号化できない。 */
const key = (bytes: number) =>
  z.base64url().refine((value) => Buffer.from(value, "base64url").length === bytes);
const subscriptionInput = z.object({
  endpoint: z.string().max(2000).refine(isPushEndpoint),
  p256dh: key(65),
  auth: key(16),
});

/** 1人の、ログインしているすべての端末に送る。届かなくなった端末は消す。 */
async function sendTo(db: Database, push: SendPush, userId: string, message: PushMessage) {
  const targets = await db
    .select({
      sessionId: pushSubscriptions.sessionId,
      endpoint: pushSubscriptions.endpoint,
      p256dh: pushSubscriptions.p256dh,
      auth: pushSubscriptions.auth,
    })
    .from(pushSubscriptions)
    .innerJoin(sessions, eq(sessions.id, pushSubscriptions.sessionId))
    .where(and(eq(sessions.userId, userId), gt(sessions.expiresAt, new Date())));
  const payload = JSON.stringify(message);
  await Promise.all(
    targets.map(async ({ sessionId, ...target }) => {
      try {
        if ((await push(target, payload)) === "sent") return;
        // 送っている間に登録し直していたら、新しいほうは残す。
        await db
          .delete(pushSubscriptions)
          .where(and(eq(pushSubscriptions.sessionId, sessionId), eq(pushSubscriptions.endpoint, target.endpoint)));
      } catch (error) {
        console.error((error as Error).message);
      }
    }),
  );
}

type Payment = Pick<PurchaseState, "status" | "paidAmount">;
/** 依頼者に知らせること。 */
export type ErrandNews =
  | { kind: "accepted" }
  | { kind: "declined" }
  | { kind: "recorded"; before: Payment; after: Payment };

/** 通知の見出し。知らせることが無ければ null。 */
export function newsTitle(name: string, news: ErrandNews, count = 1): string | null {
  const many = count > 1 ? `${count}件` : "";
  if (news.kind === "accepted") return `${name}さんがお使いを${many}承諾しました`;
  if (news.kind === "declined") return `${name}さんがお使いを辞退しました`;
  const { before, after } = news;
  if (before.status === after.status) {
    return before.paidAmount === after.paidAmount ? null : `${name}さんが支払額を変えました`;
  }
  return {
    bought: `${name}さんが買いました`,
    sold_out: `${name}さんから「売切」の連絡です`,
    given_up: `${name}さんが買うのを断念しました`,
    planned: `${name}さんが「未購入」に戻しました`,
  }[after.status];
}

/** itemIds の頒布物を頼んだ人に知らせる。何人かの分が混ざっていたら、イベントごとに1つずつ送る。 */
async function notifyRequesters(db: Database, push: SendPush, name: string, itemIds: string[], news: ErrandNews) {
  const rows = await db
    .select({
      itemId: items.id,
      title: items.title,
      circleName: circles.name,
      dayId: exhibits.dayId,
      eventId: events.id,
      ownerId: events.ownerId,
    })
    .from(items)
    .innerJoin(exhibits, eq(exhibits.id, items.exhibitId))
    .innerJoin(circles, eq(circles.id, exhibits.circleId))
    .innerJoin(events, eq(events.id, exhibits.eventId))
    .where(inArray(items.id, itemIds))
    .orderBy(asc(items.createdAt), asc(items.id));
  for (const mine of Map.groupBy(rows, ({ eventId }) => eventId).values()) {
    const [{ itemId, title: itemTitle, circleName, dayId, eventId, ownerId }] = mine;
    const title = newsTitle(name, news, mine.length);
    if (!title) continue;
    const lines = [`${itemTitle}(${circleName})${mine.length > 1 ? ` ほか${mine.length - 1}件` : ""}`];
    if (news.kind === "recorded" && news.after.status === "bought") {
      const { paidAmount } = news.after;
      lines.push(`支払額 ${paidAmount === null ? "未入力" : `${paidAmount.toLocaleString("ja-JP")}円`}`);
    }
    // 開いたときに、別の開催日を選んでいて見つからないことが無いようにする。
    const day = mine.every((row) => row.dayId === dayId) ? `&day=${dayId}` : "";
    await sendTo(db, push, ownerId, {
      title,
      body: lines.join("\n"),
      url: `/events/${eventId}/errands?tab=requested${day}`,
      tag: `errand-${itemId}`,
    });
  }
}

export type Notify = (name: string, itemIds: string[], news: ErrandNews) => void;

/**
 * 保存が終わったあとに呼ぶ。返事を待たせず、送れなくても保存は成功のままにする。
 * app は動き続けるので、応答を返したあとも送り終わるまで進む。
 */
export const createNotify =
  (getDb: () => Database, push: SendPush): Notify =>
  (name, itemIds, news) => {
    if (itemIds.length === 0) return;
    notifyRequesters(getDb(), push, name, itemIds, news).catch((error) => console.error("通知を用意できない", error));
  };

/** この端末の通知の設定。端末は、ログイン(session)で見分ける。 */
export function notificationRoutes(getDb: () => Database, push: SendPush) {
  return (
    new Hono<UserEnv>()
      /** 登録に使う公開鍵と、この端末の登録。登録していなければ endpoint は null。 */
      .get("/", async (c) => {
        const [saved] = await getDb()
          .select({ endpoint: pushSubscriptions.endpoint })
          .from(pushSubscriptions)
          .where(eq(pushSubscriptions.sessionId, c.get("sessionId")));
        return c.json({ publicKey: pushKeys().publicKey, endpoint: saved?.endpoint ?? null });
      })
      /** この端末に送るようにし、届くことを確かめられるよう1つ送る。 */
      .put("/", validJson(subscriptionInput), async (c) => {
        const input = c.req.valid("json");
        const sessionId = c.get("sessionId");
        await getDb().transaction(async (tx) => {
          // 同じ端末で、前にログインしていた人の分。次の人の端末に届かないようにする。
          await tx
            .delete(pushSubscriptions)
            .where(and(eq(pushSubscriptions.endpoint, input.endpoint), ne(pushSubscriptions.sessionId, sessionId)));
          await tx
            .insert(pushSubscriptions)
            .values({ sessionId, ...input })
            .onConflictDoUpdate({ target: pushSubscriptions.sessionId, set: input });
        });
        const message: PushMessage = {
          title: "通知をオンにしました",
          body: "お使いの返事と購入の記録が、この端末に届きます",
          url: "/notifications",
          tag: "enabled",
        };
        push(input, JSON.stringify(message)).catch((error) => console.error((error as Error).message));
        return c.json({ id: sessionId });
      })
      .delete("/", async (c) => {
        await getDb().delete(pushSubscriptions).where(eq(pushSubscriptions.sessionId, c.get("sessionId")));
        return c.body(null, 204);
      })
  );
}
