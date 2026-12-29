import { and, eq, inArray, lt, type SQL } from "drizzle-orm";
import type { Database } from "./db";
import { errands, events, exhibits, items, purchases } from "./db/schema";

// 頒布物・サークル・イベント・グループが変わったときに、付いているお使いも合わせて変える。
// 購入の行を先にロックし、購入の記録や承諾と重なっても1つずつ進むようにする。

/** 変えようとしたものが、お使いで購入済になっている。保存を取り消すために投げる。 */
export class ErrandBought extends Error {}
/** 消そうとしたものに、承諾済みのお使いがある。 */
export class ErrandAccepted extends Error {}

export const BOUGHT_ERROR = { error: "お使いで購入済なので、頼む内容を変えられません" };
export const ACCEPTED_ERROR = { error: "承諾済みのお使いがあるので、削除できません" };

/** 返事待ちか、承諾済み。 */
export const isActive = inArray(errands.status, ["pending", "accepted"]);

/** 頒布物の購入をロックして読む。where には items・exhibits の条件を渡す。 */
export const lockPurchases = (tx: Database, where: SQL | undefined) =>
  tx
    .select({
      id: purchases.id,
      itemId: items.id,
      qty: purchases.qty,
      priority: purchases.priority,
      status: purchases.status,
      paidAmount: purchases.paidAmount,
      recordedAt: purchases.recordedAt,
      createdAt: purchases.createdAt,
      ownerId: events.ownerId,
    })
    .from(purchases)
    .innerJoin(items, eq(items.id, purchases.itemId))
    .innerJoin(exhibits, eq(exhibits.id, items.exhibitId))
    .innerJoin(events, eq(events.id, exhibits.eventId))
    .where(where)
    .orderBy(purchases.id)
    .for("update", { of: purchases });
export type LockedPurchase = Awaited<ReturnType<typeof lockPurchases>>[number];

const activeOf = (tx: Database, rows: { id: string }[]) =>
  tx
    .select({ id: errands.id, purchaseId: errands.purchaseId, status: errands.status })
    .from(errands)
    .where(
      and(
        inArray(
          errands.purchaseId,
          rows.map(({ id }) => id),
        ),
        isActive,
      ),
    )
    .for("update");

/**
 * 頼む内容が変わったので、承諾済みのお使いを返事待ちに戻す。
 * 購入済のものがあれば、変更ごと取り消す。keepBought なら、それだけをそのまま残す。
 */
export async function askAgain(tx: Database, where: SQL | undefined, { keepBought = false } = {}) {
  const rows = await lockPurchases(tx, where);
  for (const { id, purchaseId, status } of await activeOf(tx, rows)) {
    const purchase = rows.find((row) => row.id === purchaseId)!;
    if (status === "accepted" && purchase.status === "bought") {
      if (keepBought) continue;
      throw new ErrandBought();
    }
    const [{ version }] = await tx.select({ version: errands.version }).from(errands).where(eq(errands.id, id));
    await tx.update(errands).set({ status: "pending", version: version + 1 }).where(eq(errands.id, id));
    await tx.update(purchases).set({ assigneeId: purchase.ownerId }).where(eq(purchases.id, purchaseId));
  }
}

/** 頒布物・サークル・イベントを消す前に呼ぶ。立替の記録ごと消えないよう、承諾済みのお使いがあれば断る。 */
export async function refuseAccepted(tx: Database, where: SQL | undefined) {
  const active = await activeOf(tx, await lockPurchases(tx, where));
  if (active.some(({ status }) => status === "accepted")) throw new ErrandAccepted();
}

/** 受託者のイベントを消す前に呼ぶ。承諾済みがあれば断り、返事待ちは取り消す。 */
export async function leaveAssigned(tx: Database, eventId: string) {
  const assigned = await tx
    .select({ status: errands.status })
    .from(errands)
    .where(and(eq(errands.assigneeEventId, eventId), isActive))
    .for("update");
  if (assigned.some(({ status }) => status === "accepted")) throw new ErrandAccepted();
  await tx
    .update(errands)
    .set({ status: "cancelled" })
    .where(and(eq(errands.assigneeEventId, eventId), eq(errands.status, "pending")));
}

/**
 * グループを抜けたときなどに、返事待ちの依頼を取り消す。承諾済みのものは、2人の間に残す。
 * userId を渡すと、その人が頼んだものと頼まれたものだけにする。
 */
export async function cancelPending(tx: Database, groupId: string, userId?: string) {
  const requested = (id: string) =>
    tx
      .select({ id: purchases.id })
      .from(purchases)
      .innerJoin(items, eq(items.id, purchases.itemId))
      .innerJoin(exhibits, eq(exhibits.id, items.exhibitId))
      .innerJoin(events, eq(events.id, exhibits.eventId))
      .where(eq(events.ownerId, id));
  const pending = and(eq(errands.groupId, groupId), eq(errands.status, "pending"));
  if (!userId) {
    await tx.update(errands).set({ status: "cancelled" }).where(pending);
    return;
  }
  await tx.update(errands).set({ status: "cancelled" }).where(and(pending, eq(errands.assigneeId, userId)));
  await tx
    .update(errands)
    .set({ status: "cancelled" })
    .where(and(pending, inArray(errands.purchaseId, requested(userId))));
}

/**
 * 終わったお使いの購入が、二重に買った記録のために足したもので、もう購入済でなければ消す。
 * 元の購入が残っているので、依頼者のリストに同じ頒布物が2つ並ばないようにする。
 */
export async function dropExtra(tx: Database, purchase: LockedPurchase) {
  if (purchase.status === "bought") return;
  const isOlder = and(eq(purchases.itemId, purchase.itemId), lt(purchases.createdAt, purchase.createdAt));
  const older = await tx.$count(purchases, isOlder);
  if (older > 0) await tx.delete(purchases).where(eq(purchases.id, purchase.id));
}
