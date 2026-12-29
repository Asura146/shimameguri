import { and, eq, isNull, or, type SQL, sql } from "drizzle-orm";
import type { Database } from "./db";
import { errands, events, exhibits, items, paymentChanges, purchases, settlements } from "./db/schema";
import { ErrandAccepted } from "./errand-changes";
import type { PurchaseState } from "./record-rules";

// 立替は「依頼者のイベントと受託者」の組ごとに1つにまとめる。どちらの人から見ても、同じ金額になる。

export type Account = { eventId: string; assigneeId: string };
type Payment = Pick<PurchaseState, "status" | "paidAmount">;

/** 支払額の変更を履歴に残す。買った記録が関わらない変更(売切など)は、お金が動かないので残さない。 */
export async function logPayment(
  tx: Database,
  { assigneeId, assigneeEventId }: Pick<typeof errands.$inferSelect, "assigneeId" | "assigneeEventId">,
  itemId: string | null,
  before: Payment,
  after: Payment,
) {
  if (before.status !== "bought" && after.status !== "bought") return;
  if (before.status === after.status && before.paidAmount === after.paidAmount) return;
  const [{ title, eventId }] = await tx
    .select({ title: items.title, eventId: exhibits.eventId })
    .from(items)
    .innerJoin(exhibits, eq(exhibits.id, items.exhibitId))
    .where(eq(items.id, itemId!));
  await tx.insert(paymentChanges).values({
    eventId,
    assigneeId,
    assigneeEventId,
    title,
    statusBefore: before.status,
    amountBefore: before.paidAmount,
    statusAfter: after.status,
    amountAfter: after.paidAmount,
    // 既定値(トランザクションの始まり)では、ほかの記録を待ったときに順番が入れ替わる。
    createdAt: new Date(),
  });
}

/** お使いで買ったもの。errands・purchases・items・exhibits をつないだ問い合わせで使う。 */
export const isBoughtErrand = and(eq(errands.status, "accepted"), eq(purchases.status, "bought"));

/** 立替のある組。where には、errands と paymentChanges のどちらかを選ぶ条件を、それぞれ渡す。 */
async function findAccounts(db: Database, ofErrands: SQL, ofChanges: SQL): Promise<Account[]> {
  const bought = await db
    .selectDistinct({ eventId: exhibits.eventId, assigneeId: errands.assigneeId })
    .from(errands)
    .innerJoin(purchases, eq(purchases.id, errands.purchaseId))
    .innerJoin(items, eq(items.id, purchases.itemId))
    .innerJoin(exhibits, eq(exhibits.id, items.exhibitId))
    .where(and(isBoughtErrand, ofErrands));
  // 買った記録を取り消したものも、精算した額が残っていることがある。
  const changed = await db
    .selectDistinct({ eventId: paymentChanges.eventId, assigneeId: paymentChanges.assigneeId })
    .from(paymentChanges)
    .where(ofChanges);
  return [...new Map([...bought, ...changed].map((account) => [`${account.eventId}/${account.assigneeId}`, account])).values()];
}

/** イベントの持ち主が頼んだもの。 */
export const requestedAccounts = (db: Database, eventId: string) =>
  findAccounts(db, eq(exhibits.eventId, eventId), eq(paymentChanges.eventId, eventId));
/** イベントに届いたお使いで、持ち主が立て替えたもの。 */
export const receivedAccounts = (db: Database, eventId: string) =>
  findAccounts(db, eq(errands.assigneeEventId, eventId), eq(paymentChanges.assigneeEventId, eventId));

/** この組の精算。 */
export const inAccount = ({ eventId, assigneeId }: Account) =>
  and(eq(settlements.eventId, eventId), or(eq(settlements.fromUserId, assigneeId), eq(settlements.toUserId, assigneeId)));

/** 立替の合計と、残りの金額。balance が正なら依頼者が渡し、負なら受託者が返す。支払額が未入力のものは、件数だけ数える。 */
export async function readBalance(db: Database, account: Account) {
  const [bought] = await db
    .select({
      paid: sql`coalesce(sum(${purchases.paidAmount}), 0)`.mapWith(Number),
      unknownPaid: sql`count(*) filter (where ${purchases.paidAmount} is null)`.mapWith(Number),
    })
    .from(errands)
    .innerJoin(purchases, eq(purchases.id, errands.purchaseId))
    .innerJoin(items, eq(items.id, purchases.itemId))
    .innerJoin(exhibits, eq(exhibits.id, items.exhibitId))
    .where(and(isBoughtErrand, eq(exhibits.eventId, account.eventId), eq(errands.assigneeId, account.assigneeId)));
  const [{ settled }] = await db
    .select({
      settled:
        sql`coalesce(sum(case when ${settlements.toUserId} = ${account.assigneeId} then ${settlements.amount} else -${settlements.amount} end), 0)`.mapWith(
          Number,
        ),
    })
    .from(settlements)
    .where(and(inAccount(account), isNull(settlements.cancelledAt)));
  return { ...bought, settled, balance: bought.paid - settled };
}

/** イベントを消す前に呼ぶ。渡し過ぎたお金の記録などが、返す前に消えないようにする。 */
export async function refuseUnsettled(tx: Database, eventId: string) {
  for (const account of [...(await requestedAccounts(tx, eventId)), ...(await receivedAccounts(tx, eventId))]) {
    if ((await readBalance(tx, account)).balance !== 0) throw new ErrandAccepted();
  }
}

/** イベントの持ち主。精算の間は消されず、ほかの精算とも重ならないようにロックする。 */
export async function lockOwner(tx: Database, eventId: string) {
  const [event] = await tx
    .select({ ownerId: events.ownerId })
    .from(events)
    .where(eq(events.id, eventId))
    .for("no key update");
  return event?.ownerId;
}
