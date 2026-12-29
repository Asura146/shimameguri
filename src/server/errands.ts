import { randomUUID } from "node:crypto";
import { and, asc, count, desc, eq, inArray, isNotNull, ne, or, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { Hono } from "hono";
import * as z from "zod";
import { normalizeName } from "@/lib/normalize-name";
import { formatSpace, type Space } from "@/lib/parser/space";
import type { EventEnv, UserEnv } from "./auth";
import { withMenus, withSpace } from "./circles";
import type { Database } from "./db";
import {
  circleAuthors,
  circles,
  errands,
  eventDays,
  events,
  exhibits,
  groupMembers,
  groups,
  items,
  menuImages,
  purchases,
  users,
} from "./db/schema";
import { BOUGHT_ERROR, dropExtra, isActive, type LockedPurchase, lockPurchases } from "./errand-changes";
import { CANDIDATE_REASONS, ERRAND_FALLBACKS, ERRANDS_AT_ONCE_MAX } from "./errand-rules";
import { BUDGET_MAX } from "./event-rules";
import { canEdit } from "./group-rules";
import { QTY_MAX } from "./item-rules";
import type { Notify } from "./notifications";
import { logPayment } from "./payments";
import { recordInput } from "./record-input";
import { resolveRecord } from "./record-rules";
import { INVALID, validJson } from "./valid-json";

/** 頼む内容。数量は購入の数量を書き換える。 */
const errandValues = z.object({
  qty: z.int().min(1).max(QTY_MAX),
  /** 上限の金額(合計)。 */
  maxPrice: z.int().min(0).max(BUDGET_MAX).nullable(),
  fallback: z.enum(ERRAND_FALLBACKS),
});
/** id は画面が決める。 */
const requestInput = errandValues.extend({
  id: z.uuid(),
  purchaseId: z.uuid(),
  groupId: z.uuid(),
  assigneeId: z.uuid(),
});
const isUnique = (values: string[]) => new Set(values).size === values.length;
/** まとめて頼むとき。相手と売切時の指示は、全部で同じにする。 */
const batchInput = requestInput.pick({ groupId: true, assigneeId: true, fallback: true }).extend({
  errands: z
    .array(requestInput.pick({ id: true, purchaseId: true, qty: true, maxPrice: true }))
    .min(1)
    .max(ERRANDS_AT_ONCE_MAX)
    .refine((rows) => isUnique(rows.map(({ id }) => id)) && isUnique(rows.map(({ purchaseId }) => purchaseId))),
});
/** version は、画面を開いたときのもの。 */
const changeInput = errandValues.extend({ version: z.int() });
const answerInput = z.object({ accept: z.boolean(), version: z.int() });
/** まとめて承諾するとき。 */
const acceptInput = z.object({
  errands: z
    .array(z.object({ id: z.uuid(), version: z.int() }))
    .min(1)
    .max(ERRANDS_AT_ONCE_MAX)
    .refine((rows) => isUnique(rows.map(({ id }) => id))),
});

const NOT_FOUND = { error: "お使いが見つかりません" };
const PURCHASE_NOT_FOUND = { error: "購入が見つかりません" };
const CHANGED = { error: "お使いの内容が変わっています。開き直してください" };
/** 頼めない理由ごとの応答。 */
const REFUSALS = {
  missing: { body: PURCHASE_NOT_FOUND, status: 404 },
  busy: { body: CHANGED, status: 409 },
  unavailable: { body: { error: "この人には頼めません。グループを抜けたか、参加する日が変わっています" }, status: 422 },
  invalid: { body: INVALID, status: 400 },
} as const;
const NOT_YOURS = { error: "承諾していないお使いは記録できません" };

/** 頒布物から、依頼者のイベントまでをつなぐ。 */
const itemColumns = {
  id: items.id,
  exhibitId: items.exhibitId,
  title: items.title,
  kind: items.kind,
  price: items.price,
  imageId: items.imageId,
};

const requester = alias(users, "requester");

/** 自分のイベントに届いているお使い。承諾したあとに取り消されたものも、知らせるために返す。 */
async function readReceived(db: Database, eventId: string, userId: string) {
  const rows = await db
    .select({
      id: errands.id,
      purchaseId: errands.purchaseId,
      requestStatus: errands.status,
      maxPrice: errands.maxPrice,
      fallback: errands.fallback,
      handedOver: errands.handedOver,
      version: errands.version,
      requester: { id: requester.id, name: requester.name },
      qty: purchases.qty,
      priority: purchases.priority,
      status: purchases.status,
      paidAmount: purchases.paidAmount,
      recordedAt: purchases.recordedAt,
      item: itemColumns,
      /** 依頼者のイベント。画像を読むのに使う。 */
      eventId: exhibits.eventId,
      date: eventDays.date,
      circleName: circles.name,
      spaceRaw: exhibits.spaceRaw,
      hall: exhibits.hall,
      block: exhibits.block,
      number: exhibits.number,
      side: exhibits.side,
    })
    .from(errands)
    .innerJoin(purchases, eq(purchases.id, errands.purchaseId))
    .innerJoin(items, eq(items.id, purchases.itemId))
    .innerJoin(exhibits, eq(exhibits.id, items.exhibitId))
    .innerJoin(circles, eq(circles.id, exhibits.circleId))
    .innerJoin(eventDays, eq(eventDays.id, exhibits.dayId))
    .innerJoin(events, eq(events.id, exhibits.eventId))
    .innerJoin(requester, eq(requester.id, events.ownerId))
    .where(
      and(
        eq(errands.assigneeEventId, eventId),
        eq(errands.assigneeId, userId),
        or(isActive, and(eq(errands.status, "cancelled"), isNotNull(errands.acceptedAt))),
      ),
    )
    // まとめて頼んだものは頼んだ時刻が同じなので、依頼者が登録した順に並べる。
    .orderBy(asc(eventDays.date), asc(errands.createdAt), asc(items.createdAt), asc(errands.id));
  const active = new Set(rows.filter((row) => row.requestStatus !== "cancelled").map((row) => row.purchaseId));
  // 取り消されたあとに頼み直されたものは、新しいほうだけを見せる。
  const shown = rows.filter((row) => row.requestStatus !== "cancelled" || !active.has(row.purchaseId));
  const menus = await withMenus(
    db,
    [...new Set(shown.map(({ item }) => item.exhibitId))].map((id) => ({ id })),
  );
  return shown.map((row) => ({
    ...withSpace(row),
    // 取り消されたあとの購入は依頼者だけのものなので、誰がいくらで買ったかは見せない。
    ...(row.requestStatus === "cancelled" && { status: "planned" as const, paidAmount: null, recordedAt: null }),
    menuImageIds: menus.find(({ id }) => id === row.item.exhibitId)?.menuImageIds ?? [],
  }));
}

/** 依頼者に見せる、購入ごとのお使い。返事待ちか承諾済みのもの、無ければ最後に辞退されたもの。 */
export async function errandsOf(db: Database, purchaseIds: string[]) {
  const rows = await db
    .select({
      id: errands.id,
      purchaseId: errands.purchaseId,
      requestStatus: errands.status,
      maxPrice: errands.maxPrice,
      fallback: errands.fallback,
      handedOver: errands.handedOver,
      version: errands.version,
      assignee: { id: users.id, name: users.name },
    })
    .from(errands)
    .innerJoin(users, eq(users.id, errands.assigneeId))
    .where(inArray(errands.purchaseId, purchaseIds))
    .orderBy(desc(errands.createdAt), desc(errands.id));
  return (purchaseId: string) => {
    const mine = rows.filter((row) => row.purchaseId === purchaseId);
    const active = mine.find(({ requestStatus }) => requestStatus === "pending" || requestStatus === "accepted");
    const shown = active ?? (mine[0]?.requestStatus === "declined" ? mine[0] : undefined);
    return shown ?? null;
  };
}

/** お使いを頼まれた人が、依頼者のイベントの画像を見てよいか。頼まれた頒布物と、その配置のお品書きだけを許す。 */
export async function canSeeErrandImage(db: Database, eventId: string, imageId: string, userId: string) {
  const menus = db.select({ id: menuImages.exhibitId }).from(menuImages).where(eq(menuImages.imageId, imageId));
  const rows = await db
    .select({ id: errands.id })
    .from(errands)
    .innerJoin(purchases, eq(purchases.id, errands.purchaseId))
    .innerJoin(items, eq(items.id, purchases.itemId))
    .innerJoin(exhibits, eq(exhibits.id, items.exhibitId))
    .where(
      and(
        eq(errands.assigneeId, userId),
        isActive,
        eq(exhibits.eventId, eventId),
        or(eq(items.imageId, imageId), inArray(exhibits.id, menus)),
      ),
    )
    .limit(1);
  return rows.length > 0;
}

/**
 * お使いを頼める人。このイベントを共有しているグループの人のうち、共有しているイベントにその日があるもの。
 * tx の中で lock を付けて呼ぶと、保存が終わるまで抜けたり共有を替えたりできないようにする。
 */
async function membersGoing(db: Database, eventId: string, userId: string, date: string, lock = false) {
  const me = alias(groupMembers, "me");
  const query = db
    .select({
      groupId: groups.id,
      groupName: groups.name,
      userId: users.id,
      name: users.name,
      eventId: eventDays.eventId,
      dayId: eventDays.id,
    })
    .from(groupMembers)
    .innerJoin(me, and(eq(me.groupId, groupMembers.groupId), eq(me.userId, userId), eq(me.eventId, eventId)))
    .innerJoin(groups, eq(groups.id, groupMembers.groupId))
    .innerJoin(users, eq(users.id, groupMembers.userId))
    .innerJoin(eventDays, and(eq(eventDays.eventId, groupMembers.eventId), eq(eventDays.date, date)))
    .where(ne(groupMembers.userId, userId))
    .orderBy(asc(groups.createdAt), asc(groupMembers.createdAt), asc(users.id));
  if (!lock) return query;
  // 自分の行(me)は別名なので、drizzle からは相手の行だけをロックできる。自分の分は、呼ぶ側で先にロックする。
  return query.for("share", { of: groupMembers });
}

/** 頒布物のある配置。サークルを見比べるのに使う。 */
async function findSpots(db: Database, where: SQL) {
  const rows = await db
    .select({
      dayId: exhibits.dayId,
      date: eventDays.date,
      circleId: circles.id,
      name: circles.name,
      hall: exhibits.hall,
      block: exhibits.block,
      number: exhibits.number,
      side: exhibits.side,
    })
    .from(exhibits)
    .innerJoin(circles, eq(circles.id, exhibits.circleId))
    .innerJoin(eventDays, eq(eventDays.id, exhibits.dayId))
    .where(where);
  const authors = await db
    .select({ circleId: circleAuthors.circleId, xHandle: circleAuthors.xHandle })
    .from(circleAuthors)
    .where(
      inArray(
        circleAuthors.circleId,
        rows.map(({ circleId }) => circleId),
      ),
    );
  return rows.map(withSpace).map((row) => ({
    ...row,
    handles: authors.flatMap(({ circleId, xHandle }) => (circleId === row.circleId && xHandle ? [xHandle.toLowerCase()] : [])),
  }));
}
type Spot = Awaited<ReturnType<typeof findSpots>>[number];

const isSameCircle = (a: Spot, b: Spot) =>
  normalizeName(a.name) === normalizeName(b.name) ||
  a.handles.some((handle) => b.handles.includes(handle)) ||
  (a.space !== null && b.space !== null && formatSpace(a.space) === formatSpace(b.space));
/** ホールの書き方は「東」と「東4」のように人によって違うので、地区だけを比べる。 */
const isSameBlock = (a: Space | null, b: Space | null) =>
  a !== null && b !== null && a.hall.charAt(0) === b.hall.charAt(0) && a.block === b.block;

const purchaseIn = (eventId: string, purchaseId: string) =>
  and(eq(purchases.id, purchaseId), eq(exhibits.eventId, eventId));

/**
 * 依頼者の側の API。イベントの下に置き、変更できるのは持ち主だけなのを組み込む側(eventRoutes)が先に確かめる。
 */
export function eventErrandRoutes(getDb: () => Database) {
  /** 依頼者のお使いと、その購入をロックして読む。購入を先にロックする理由は errand-changes.ts を見る。 */
  const lockErrand = async (tx: Database, eventId: string, id: string) => {
    const [found] = await tx.select({ purchaseId: errands.purchaseId }).from(errands).where(eq(errands.id, id));
    const [purchase] = found ? await lockPurchases(tx, purchaseIn(eventId, found.purchaseId)) : [];
    if (!purchase) return null;
    const [errand] = await tx
      .select()
      .from(errands)
      .where(and(eq(errands.id, id), eq(errands.purchaseId, purchase.id)))
      .for("update");
    return errand ? { errand, purchase } : null;
  };

  /** 頼む。断ったときだけ、その理由を返す。途中まで頼んだものは残さない。 */
  const request = async (eventId: string, userId: string, input: z.infer<typeof batchInput>) => {
    try {
      await getDb().transaction((tx) => requestAll(tx, eventId, userId, input));
    } catch (error) {
      if (error instanceof Refused) return error.reason;
      throw error;
    }
  };

  return (
    new Hono<EventEnv>()
      /** このイベントに届いたお使い。自分が頼んだものは、購入(/purchases)に付けて返す。 */
      .get("/:eventId/errands", async (c) =>
        c.json(
          canEdit(c.get("role")) ? await readReceived(getDb(), c.req.param("eventId"), c.get("user").id) : [],
        ),
      )
      /** 頼む相手の候補。そのサークルに行く人、同じブロックに行く人、その日に参加する人の順に並べる。 */
      .get("/:eventId/purchases/:purchaseId/candidates", async (c) => {
        const db = getDb();
        const eventId = c.req.param("eventId");
        const purchaseId = z.uuid().safeParse(c.req.param("purchaseId"));
        const [target] =
          purchaseId.success && canEdit(c.get("role"))
            ? await db
                .select({ exhibitId: exhibits.id })
                .from(purchases)
                .innerJoin(items, eq(items.id, purchases.itemId))
                .innerJoin(exhibits, eq(exhibits.id, items.exhibitId))
                .where(purchaseIn(eventId, purchaseId.data))
            : [];
        if (!target) return c.json(PURCHASE_NOT_FOUND, 404);
        const [spot] = await findSpots(db, eq(exhibits.id, target.exhibitId));
        const members = await membersGoing(db, eventId, c.get("user").id, spot.date);
        const plans = await findSpots(
          db,
          inArray(
            exhibits.dayId,
            members.map(({ dayId }) => dayId),
          ),
        );
        const candidates = members.map(({ dayId, groupId, groupName, userId, name }) => {
          const theirs = plans.filter((plan) => plan.dayId === dayId);
          const reason: (typeof CANDIDATE_REASONS)[number] = theirs.some((plan) => isSameCircle(plan, spot))
            ? "circle"
            : theirs.some((plan) => isSameBlock(plan.space, spot.space))
              ? "block"
              : "day";
          return { groupId, groupName, userId, name, reason };
        });
        const rank = ({ reason }: (typeof candidates)[number]) => CANDIDATE_REASONS.indexOf(reason);
        const sorted = candidates.toSorted((a, b) => rank(a) - rank(b));
        // いくつかのグループで一緒の人は、勧める理由の強いほうだけを出す。
        return c.json(sorted.filter(({ userId }, i) => sorted.findIndex((other) => other.userId === userId) === i));
      })
      /** お使いを頼む。 */
      .post("/:eventId/errands", validJson(requestInput), async (c) => {
        const { groupId, assigneeId, fallback, ...errand } = c.req.valid("json");
        const input = { groupId, assigneeId, fallback, errands: [errand] };
        const refused = await request(c.req.param("eventId"), c.get("user").id, input);
        if (refused) return c.json(REFUSALS[refused].body, REFUSALS[refused].status);
        return c.json({ id: errand.id }, 201);
      })
      /** いくつかの頒布物を、同じ人にまとめて頼む。1つでも頼めなければ、どれも頼まない。 */
      .post("/:eventId/errands/batch", validJson(batchInput), async (c) => {
        const input = c.req.valid("json");
        const refused = await request(c.req.param("eventId"), c.get("user").id, input);
        if (refused) return c.json(REFUSALS[refused].body, REFUSALS[refused].status);
        return c.json({ id: input.errands[0].id }, 201);
      })
      /** 頼む内容を変える。承諾済みなら返事待ちに戻し、もう一度承諾してもらう。 */
      .put("/:eventId/errands/:errandId", validJson(changeInput), async (c) => {
        const id = z.uuid().safeParse(c.req.param("errandId"));
        if (!id.success) return c.json(NOT_FOUND, 404);
        const { version, qty, maxPrice, fallback } = c.req.valid("json");
        const result = await getDb().transaction(async (tx) => {
          const found = await lockErrand(tx, c.req.param("eventId"), id.data);
          if (!found) return "missing";
          const { errand, purchase } = found;
          if (errand.version !== version || (errand.status !== "pending" && errand.status !== "accepted")) return "changed";
          if (errand.status === "accepted" && purchase.status === "bought") return "bought";
          if (purchase.qty === qty && errand.maxPrice === maxPrice && errand.fallback === fallback) return "saved";
          await tx
            .update(errands)
            .set({ maxPrice, fallback, status: "pending", version: version + 1 })
            .where(eq(errands.id, errand.id));
          await tx.update(purchases).set({ assigneeId: purchase.ownerId }).where(eq(purchases.id, purchase.id));
          await saveQty(tx, purchase, qty);
          return "saved";
        });
        if (result === "missing") return c.json(NOT_FOUND, 404);
        if (result === "changed") return c.json(CHANGED, 409);
        if (result === "bought") return c.json(BOUGHT_ERROR, 422);
        return c.json({ id: id.data });
      })
      /** 取り消す。承諾済みでも、買う前なら取り消せる。 */
      .delete("/:eventId/errands/:errandId", async (c) => {
        const id = z.uuid().safeParse(c.req.param("errandId"));
        if (!id.success) return c.json(NOT_FOUND, 404);
        const result = await getDb().transaction(async (tx) => {
          const found = await lockErrand(tx, c.req.param("eventId"), id.data);
          if (!found) return "missing";
          const { errand, purchase } = found;
          if (errand.status === "accepted" && purchase.status === "bought") return "bought";
          if (errand.status === "cancelled") return "saved";
          await endErrand(tx, errand.id, purchase, "cancelled");
          return "saved";
        });
        if (result === "missing") return c.json(NOT_FOUND, 404);
        if (result === "bought") return c.json(BOUGHT_ERROR, 422);
        return c.body(null, 204);
      })
  );
}

/** 頼めない。まとめて頼んだものを全部取り消すために投げる。 */
class Refused extends Error {
  constructor(readonly reason: keyof typeof REFUSALS) {
    super(reason);
  }
}

async function requestAll(tx: Database, eventId: string, userId: string, input: z.infer<typeof batchInput>) {
  const { groupId, assigneeId, fallback } = input;
  const purchaseIds = input.errands.map(({ purchaseId }) => purchaseId);
  // 重なった依頼が互いに待ち合わないよう、購入は決まった順に、まとめて先にロックする。
  const locked = await lockPurchases(tx, and(inArray(purchases.id, purchaseIds), eq(exhibits.eventId, eventId)));
  if (locked.length < purchaseIds.length) throw new Refused("missing");
  await tx
    .select({ id: groupMembers.groupId })
    .from(groupMembers)
    .where(and(eq(groupMembers.groupId, groupId), eq(groupMembers.userId, userId)))
    .for("share");
  for (const purchase of locked) {
    const { id, qty, maxPrice } = input.errands.find(({ purchaseId }) => purchaseId === purchase.id)!;
    // 応答が届かずに送り直したもの。
    if ((await tx.$count(errands, and(eq(errands.id, id), eq(errands.purchaseId, purchase.id)))) > 0) continue;
    const busy = await tx.$count(errands, and(eq(errands.purchaseId, purchase.id), isActive));
    if (busy > 0 || purchase.status !== "planned") throw new Refused("busy");
    const [{ date }] = await tx
      .select({ date: eventDays.date })
      .from(items)
      .innerJoin(exhibits, eq(exhibits.id, items.exhibitId))
      .innerJoin(eventDays, eq(eventDays.id, exhibits.dayId))
      .where(eq(items.id, purchase.itemId));
    const member = (await membersGoing(tx, eventId, userId, date, true)).find(
      (row) => row.groupId === groupId && row.userId === assigneeId,
    );
    if (!member) throw new Refused("unavailable");
    const created = await tx
      .insert(errands)
      .values({ id, purchaseId: purchase.id, groupId, assigneeId, assigneeEventId: member.eventId, maxPrice, fallback })
      .onConflictDoNothing({ target: errands.id })
      .returning({ id: errands.id });
    if (created.length === 0) throw new Refused("invalid");
    await saveQty(tx, purchase, qty);
  }
}

/** 数量は頒布物の編集でも変えられるので、変えたら頒布物の version も進める。 */
async function saveQty(tx: Database, purchase: LockedPurchase, qty: number) {
  if (purchase.qty === qty) return;
  await tx.update(purchases).set({ qty }).where(eq(purchases.id, purchase.id));
  const [{ version }] = await tx.select({ version: items.version }).from(items).where(eq(items.id, purchase.itemId)).for("no key update");
  await tx.update(items).set({ version: version + 1 }).where(eq(items.id, purchase.itemId));
}

/** 承諾し、購入の担当者を受託者にする。 */
async function acceptErrand(tx: Database, { id, purchaseId, assigneeId }: typeof errands.$inferSelect) {
  await tx.update(errands).set({ status: "accepted", acceptedAt: new Date() }).where(eq(errands.id, id));
  await tx.update(purchases).set({ assigneeId }).where(eq(purchases.id, purchaseId));
}

/** お使いを終わらせ、依頼者が自分で買えるように戻す。 */
async function endErrand(tx: Database, id: string, purchase: LockedPurchase, status: "cancelled" | "declined") {
  await tx.update(errands).set({ status, handedOver: false }).where(eq(errands.id, id));
  await tx.update(purchases).set({ assigneeId: purchase.ownerId }).where(eq(purchases.id, purchase.id));
  await dropExtra(tx, purchase);
}

/**
 * 受託者の側の API。グループを抜けても使えるよう、グループではなくお使いから、できることを決める。
 */
export function errandRoutes(getDb: () => Database, notify: Notify) {
  /** お使いと、その購入をロックして読む。関係のない人には、あることも教えない。 */
  const lockErrand = async (tx: Database, id: string, userId: string) => {
    const [found] = await tx.select({ purchaseId: errands.purchaseId }).from(errands).where(eq(errands.id, id));
    const [purchase] = found ? await lockPurchases(tx, eq(purchases.id, found.purchaseId)) : [];
    if (!purchase) return null;
    const [errand] = await tx.select().from(errands).where(eq(errands.id, id)).for("update");
    if (!errand || (errand.assigneeId !== userId && purchase.ownerId !== userId)) return null;
    // ロックを待つ間に、二重に買った記録として別の購入へ移っていた。端末は後で送り直す。
    if (errand.purchaseId !== purchase.id) throw new Error("お使いの購入が替わった");
    return { errand, purchase, isAssignee: errand.assigneeId === userId };
  };

  return (
    new Hono<UserEnv>()
      /** 返事をしていないお使いの数を、自分のイベントごとに返す。 */
      .get("/waiting", async (c) =>
        c.json(
          await getDb()
            .select({ eventId: events.id, eventName: events.name, count: count() })
            .from(errands)
            .innerJoin(events, eq(events.id, errands.assigneeEventId))
            .where(and(eq(errands.assigneeId, c.get("user").id), eq(errands.status, "pending")))
            .groupBy(events.id)
            .orderBy(asc(events.name), asc(events.id)),
        ),
      )
      /** 承諾するか、辞退する。承諾したあとでも、買う前なら辞退できる。 */
      .put("/:errandId/answer", validJson(answerInput), async (c) => {
        const id = z.uuid().safeParse(c.req.param("errandId"));
        if (!id.success) return c.json(NOT_FOUND, 404);
        const { accept, version } = c.req.valid("json");
        const userId = c.get("user").id;
        const result = await getDb().transaction(async (tx) => {
          const found = await lockErrand(tx, id.data, userId);
          if (!found?.isAssignee) return "missing";
          const { errand, purchase } = found;
          // 応答が届かずに送り直したもの。前に知らせてある。
          if (errand.version === version && errand.status === (accept ? "accepted" : "declined")) return { itemIds: [] };
          const answerable = errand.status === "pending" || (!accept && errand.status === "accepted");
          if (errand.version !== version || !answerable) return "changed";
          if (!accept) {
            if (errand.status === "accepted" && purchase.status === "bought") return "bought";
            await endErrand(tx, errand.id, purchase, "declined");
          } else await acceptErrand(tx, errand);
          return { itemIds: [purchase.itemId] };
        });
        if (result === "missing") return c.json(NOT_FOUND, 404);
        if (result === "changed") return c.json(CHANGED, 409);
        if (result === "bought") return c.json({ error: "購入済のお使いは辞退できません" }, 422);
        notify(c.get("user").name, result.itemIds, accept ? { kind: "accepted" } : { kind: "declined" });
        return c.json({ id: id.data });
      })
      /** いくつかのお使いを、まとめて承諾する。1つでも内容が変わっていたら、どれも承諾しない。 */
      .put("/accept", validJson(acceptInput), async (c) => {
        const input = c.req.valid("json").errands;
        const ids = input.map(({ id }) => id);
        const mine = and(inArray(errands.id, ids), eq(errands.assigneeId, c.get("user").id));
        const result = await getDb().transaction(async (tx) => {
          const found = await tx.select({ purchaseId: errands.purchaseId }).from(errands).where(mine);
          if (found.length < ids.length) return "missing";
          // 購入を、決まった順にまとめて先にロックする。理由は errand-changes.ts を見る。
          const locked = await lockPurchases(
            tx,
            inArray(
              purchases.id,
              found.map(({ purchaseId }) => purchaseId),
            ),
          );
          const rows = await tx.select().from(errands).where(mine).orderBy(errands.id).for("update");
          const versions = new Map(input.map(({ id, version }) => [id, version]));
          // 承諾済みのものは、応答が届かずに送り直したもの。
          const isReady = ({ id, status, version }: (typeof rows)[number]) =>
            version === versions.get(id) && (status === "pending" || status === "accepted");
          if (rows.length < ids.length || !rows.every(isReady)) return "changed";
          const pending = rows.filter(({ status }) => status === "pending");
          for (const errand of pending) await acceptErrand(tx, errand);
          const answered = new Set(pending.map(({ purchaseId }) => purchaseId));
          return { itemIds: locked.filter((purchase) => answered.has(purchase.id)).map(({ itemId }) => itemId) };
        });
        if (result === "missing") return c.json(NOT_FOUND, 404);
        if (result === "changed") return c.json(CHANGED, 409);
        notify(c.get("user").name, result.itemIds, { kind: "accepted" });
        return c.json({ id: ids[0] });
      })
      /**
       * 購入状況と支払額を記録する。決まりは、自分の購入の記録(purchases.ts)と同じ。
       * 取り消しや変更を知らずに買った記録は、もう払っているので、購入済として残す。
       */
      .put("/:errandId/record", validJson(recordInput), async (c) => {
        const id = z.uuid().safeParse(c.req.param("errandId"));
        if (!id.success) return c.json(NOT_FOUND, 404);
        const { status, paidAmount, recordedAt, seen } = c.req.valid("json");
        const userId = c.get("user").id;
        const result = await getDb().transaction(async (tx) => {
          const found = await lockErrand(tx, id.data, userId);
          if (!found?.isAssignee) return "missing";
          const { errand, purchase } = found;
          const saved = { status: purchase.status, paidAmount: purchase.paidAmount, recordedAt: purchase.recordedAt };
          const incoming = { status, paidAmount, recordedAt: Date.parse(recordedAt) };

          if (errand.status === "accepted") {
            const next = resolveRecord(
              { ...saved, recordedAt: saved.recordedAt?.getTime() ?? null },
              { ...incoming, seen: seen.map((date) => Date.parse(date)) },
            );
            if (!next) return { saved };
            const values = { ...next, recordedAt: new Date(next.recordedAt) };
            await tx.update(purchases).set(values).where(eq(purchases.id, purchase.id));
            await logPayment(tx, errand, purchase.itemId, saved, values);
            if (next.status !== "bought") await tx.update(errands).set({ handedOver: false }).where(eq(errands.id, errand.id));
            return { saved: values, before: saved, itemId: purchase.itemId };
          }

          if (status !== "bought" || !errand.acceptedAt) return "refused";
          let purchaseId = purchase.id;
          let values = { ...incoming, recordedAt: new Date(incoming.recordedAt) };
          if (purchase.status === "bought") {
            // 取り消したあとに、依頼者かほかの人も買っていた。どちらの支払いも残るよう、購入を足す。
            purchaseId = randomUUID();
            const { itemId, qty, priority } = purchase;
            await tx.insert(purchases).values({ id: purchaseId, itemId, assigneeId: userId, qty, priority, ...values });
          } else {
            values = { ...values, recordedAt: new Date(Math.max(incoming.recordedAt, (purchase.recordedAt?.getTime() ?? 0) + 1)) };
            await tx
              .update(errands)
              .set({ status: "cancelled" })
              .where(and(eq(errands.purchaseId, purchase.id), ne(errands.id, errand.id), isActive));
            await tx.update(purchases).set({ ...values, assigneeId: userId }).where(eq(purchases.id, purchase.id));
          }
          await tx
            .update(errands)
            .set({ status: "accepted", purchaseId, acceptedAt: new Date() })
            .where(eq(errands.id, errand.id));
          // ここまでは、この人の立替に数えていなかった。
          const before = { status: "planned", paidAmount: null } as const;
          await logPayment(tx, errand, purchase.itemId, before, values);
          return { saved: values, before, itemId: purchase.itemId };
        });
        if (result === "missing") return c.json(NOT_FOUND, 404);
        if (result === "refused") return c.json(NOT_YOURS, 403);
        const { saved, before, itemId } = result;
        if (before) notify(c.get("user").name, [itemId], { kind: "recorded", before, after: saved });
        return c.json({ id: id.data, ...saved });
      })
      /** 受け渡しが済んだかを記録する。頼んだ人と買った人の、どちらからでもできる。 */
      .put("/:errandId/handover", validJson(z.object({ handedOver: z.boolean() })), async (c) => {
        const id = z.uuid().safeParse(c.req.param("errandId"));
        if (!id.success) return c.json(NOT_FOUND, 404);
        const result = await getDb().transaction(async (tx) => {
          const found = await lockErrand(tx, id.data, c.get("user").id);
          if (!found) return "missing";
          if (found.errand.status !== "accepted" || found.purchase.status !== "bought") return "not-bought";
          await tx.update(errands).set(c.req.valid("json")).where(eq(errands.id, id.data));
          return "saved";
        });
        if (result === "missing") return c.json(NOT_FOUND, 404);
        if (result === "not-bought") return c.json({ error: "購入済になっていないお使いです" }, 422);
        return c.json({ id: id.data });
      })
  );
}
