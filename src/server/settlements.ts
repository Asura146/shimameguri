import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { Hono } from "hono";
import * as z from "zod";
import type { EventEnv, UserEnv } from "./auth";
import { withSpace } from "./circles";
import type { Database } from "./db";
import { circles, errands, eventDays, events, exhibits, items, paymentChanges, purchases, settlements, users } from "./db/schema";
import { canEdit } from "./group-rules";
import { type Account, inAccount, isBoughtErrand, lockOwner, readBalance, receivedAccounts, requestedAccounts } from "./payments";
import { INVALID, validJson } from "./valid-json";

/** 列に入る大きさ。 */
const AMOUNT_MAX = 2_000_000_000;

/** balance は、画面に出していた残りの金額。変わっていたら断り、知らない金額を精算済みにしない。 */
const settleInput = z.object({
  id: z.uuid(),
  eventId: z.uuid(),
  assigneeId: z.uuid(),
  balance: z
    .int()
    .min(-AMOUNT_MAX)
    .max(AMOUNT_MAX)
    .refine((balance) => balance !== 0),
});

const NOT_FOUND = { error: "精算が見つかりません" };
const CHANGED = { error: "立替の金額が変わっています。開き直してください" };

/** 1つの組の、金額・内訳・精算・変更の履歴。2人のどちらにも同じものを見せる。 */
async function readAccount(db: Database, account: Account) {
  const { eventId, assigneeId } = account;
  const bought = await db
    .select({
      id: errands.id,
      title: items.title,
      qty: purchases.qty,
      paidAmount: purchases.paidAmount,
      handedOver: errands.handedOver,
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
    .where(and(isBoughtErrand, eq(exhibits.eventId, eventId), eq(errands.assigneeId, assigneeId)))
    .orderBy(asc(eventDays.date), asc(items.createdAt), asc(errands.id));
  const settled = await db
    .select({
      id: settlements.id,
      toUserId: settlements.toUserId,
      amount: settlements.amount,
      settledAt: settlements.settledAt,
      recordedById: settlements.recordedById,
      cancelledAt: settlements.cancelledAt,
      cancelledById: settlements.cancelledById,
    })
    .from(settlements)
    .where(inAccount(account))
    .orderBy(desc(settlements.settledAt), desc(settlements.id));
  const changes = await db
    .select({
      id: paymentChanges.id,
      title: paymentChanges.title,
      statusBefore: paymentChanges.statusBefore,
      amountBefore: paymentChanges.amountBefore,
      statusAfter: paymentChanges.statusAfter,
      amountAfter: paymentChanges.amountAfter,
      createdAt: paymentChanges.createdAt,
    })
    .from(paymentChanges)
    .where(and(eq(paymentChanges.eventId, eventId), eq(paymentChanges.assigneeId, assigneeId)))
    .orderBy(desc(paymentChanges.createdAt), desc(paymentChanges.id));
  return {
    ...account,
    ...(await readBalance(db, account)),
    items: bought.map(withSpace),
    settlements: settled.map(({ toUserId, ...row }) => ({
      ...row,
      /** もらい過ぎた分を、受託者が返したもの。 */
      isRefund: toUserId !== assigneeId,
    })),
    changes,
  };
}

/** 精算の画面で読む API。イベントの下に置き、開いてよいかは組み込む側(eventRoutes)が先に確かめる。 */
export function eventSettlementRoutes(getDb: () => Database) {
  return (
    new Hono<EventEnv>()
      /** このイベントで頼んだものと、このイベントに届いて立て替えたもの。金額は2人の間のものなので、共有された人には見せない。 */
      .get("/:eventId/settlements", async (c) => {
        if (!canEdit(c.get("role"))) return c.json([]);
        const eventId = c.req.param("eventId");
        const userId = c.get("user").id;
        // 金額と内訳が食い違わないよう、同じ時点の内容を読む。
        const accounts = await getDb().transaction(
          async (tx) => {
            const rows = [];
            for (const account of [...(await receivedAccounts(tx, eventId)), ...(await requestedAccounts(tx, eventId))]) {
              rows.push(await readAccount(tx, account));
            }
            return rows;
          },
          { isolationLevel: "repeatable read", accessMode: "read only" },
        );
        const owners = await getDb()
          .select({ eventId: events.id, id: users.id, name: users.name })
          .from(events)
          .innerJoin(users, eq(users.id, events.ownerId))
          .where(
            inArray(
              events.id,
              accounts.map((account) => account.eventId),
            ),
          );
        const assignees = await getDb()
          .select({ id: users.id, name: users.name })
          .from(users)
          .where(
            inArray(
              users.id,
              accounts.map((account) => account.assigneeId),
            ),
          );
        return c.json(
          accounts.flatMap((account) => {
            // 買った記録をすぐに取り消したものは、見せるものが無い。
            if (account.items.length === 0 && account.settlements.length === 0) return [];
            const isAssignee = account.assigneeId === userId;
            const partner = isAssignee
              ? owners.find((owner) => owner.eventId === account.eventId)
              : assignees.find(({ id }) => id === account.assigneeId);
            // 読んでいる間に消されたとき。
            if (!partner) return [];
            return [{ ...account, isAssignee, partner: { id: partner.id, name: partner.name } }];
          }),
        );
      })
  );
}

/**
 * 精算を記録する API。受託者は依頼者のイベントを開けないので、イベントの下には置かない。
 * グループを抜けても使えるよう、できるかどうかは、依頼者と受託者の本人かで決める。
 */
export function settlementRoutes(getDb: () => Database) {
  return (
    new Hono<UserEnv>()
      /** 残りの金額を、すべて精算済みにする。 */
      .post("/", validJson(settleInput), async (c) => {
        const { id, eventId, assigneeId, balance } = c.req.valid("json");
        const userId = c.get("user").id;
        const account = { eventId, assigneeId };
        const result = await getDb().transaction(async (tx) => {
          const ownerId = await lockOwner(tx, eventId);
          if (!ownerId || (userId !== ownerId && userId !== assigneeId)) return "missing";
          // 応答が届かずに送り直したもの。
          if ((await tx.$count(settlements, and(eq(settlements.id, id), inAccount(account)))) > 0) return "saved";
          const current = await readBalance(tx, account);
          if (current.balance !== balance) {
            // 立替の無い人には、イベントがあることも教えない。
            const isKnown = userId === ownerId || current.paid > 0 || current.unknownPaid > 0 || (await tx.$count(settlements, inAccount(account))) > 0;
            return isKnown ? "changed" : "missing";
          }
          const [fromUserId, toUserId] = balance > 0 ? [ownerId, assigneeId] : [assigneeId, ownerId];
          const created = await tx
            .insert(settlements)
            .values({ id, eventId, fromUserId, toUserId, amount: Math.abs(balance), settledAt: new Date(), recordedById: userId })
            .onConflictDoNothing({ target: settlements.id })
            .returning({ id: settlements.id });
          return created.length > 0 ? "saved" : "invalid";
        });
        if (result === "missing") return c.json(NOT_FOUND, 404);
        if (result === "changed") return c.json(CHANGED, 409);
        if (result === "invalid") return c.json(INVALID, 400);
        return c.json({ id }, 201);
      })
      /** 押し間違えた精算を取り消す。記録は消さず、誰がいつ取り消したかを残す。 */
      .delete("/:settlementId", async (c) => {
        const id = z.uuid().safeParse(c.req.param("settlementId"));
        if (!id.success) return c.json(NOT_FOUND, 404);
        const userId = c.get("user").id;
        const found = await getDb().transaction(async (tx) => {
          const [target] = await tx
            .select({ eventId: settlements.eventId })
            .from(settlements)
            .where(eq(settlements.id, id.data));
          if (!target) return false;
          await lockOwner(tx, target.eventId);
          const [settlement] = await tx.select().from(settlements).where(eq(settlements.id, id.data));
          if (!settlement || (settlement.fromUserId !== userId && settlement.toUserId !== userId)) return false;
          if (!settlement.cancelledAt) {
            await tx
              .update(settlements)
              .set({ cancelledAt: new Date(), cancelledById: userId })
              .where(eq(settlements.id, id.data));
          }
          return true;
        });
        return found ? c.body(null, 204) : c.json(NOT_FOUND, 404);
      })
  );
}
