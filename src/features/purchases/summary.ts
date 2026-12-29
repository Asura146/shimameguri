import { PRIORITIES } from "@/server/item-rules";
import type { Purchase } from "./api";

type Counted = Pick<Purchase, "qty" | "status" | "paidAmount"> & { item: Pick<Purchase["item"], "price"> };
type Ranked = Pick<Purchase, "priority" | "status"> & { item: Pick<Purchase["item"], "exhibitId"> };

/** 自分で買いに行くものか。お使いを承諾した人がいる間は、その人に任せる。 */
export const isMine = ({ errand }: { errand?: Pick<NonNullable<Purchase["errand"]>, "requestStatus"> | null }) =>
  errand?.requestStatus !== "accepted";

/** 予定の金額。価格が分からなければ null。 */
export const plannedAmount = ({ qty, item }: Pick<Counted, "qty" | "item">) =>
  item.price === null ? null : item.price * qty;

/**
 * impulses は突発購入。予算と比べられるよう、払った額を予定と支払済の両方に入れる。
 * 予定金額と支払済金額を合計する。開催日や担当者ごとに出すときは、先に絞って渡す。
 * 予定には購入済も含め、買わないと決まった売切と断念は含めない。金額が分からないものは、件数だけ数える。
 */
export function summarize(purchases: Counted[], impulses: { amount: number }[] = []) {
  const impulse = impulses.reduce((sum, { amount }) => sum + amount, 0);
  const total = { planned: impulse, unpriced: 0, paid: impulse, unknownPaid: 0, impulse };
  for (const purchase of purchases) {
    if (purchase.status === "sold_out" || purchase.status === "given_up") continue;
    const planned = plannedAmount(purchase);
    if (planned === null) total.unpriced += 1;
    else total.planned += planned;
    if (purchase.status !== "bought") continue;
    if (purchase.paidAmount === null) total.unknownPaid += 1;
    else total.paid += purchase.paidAmount;
  }
  return total;
}

/** 配置ごとの、まだ買っていないもののうち一番高い優先度。0 が最も高く、無ければ入らない。 */
export function priorityRanks(purchases: Ranked[]) {
  const ranks = new Map<string, number>();
  for (const { status, priority, item } of purchases) {
    if (status !== "planned") continue;
    const rank = PRIORITIES.indexOf(priority);
    ranks.set(item.exhibitId, Math.min(rank, ranks.get(item.exhibitId) ?? rank));
  }
  return ranks;
}
