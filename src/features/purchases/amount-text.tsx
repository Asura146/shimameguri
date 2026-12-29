import { formatYen } from "@/features/events/format";
import type { Buying } from "./api";
import { plannedAmount } from "./summary";

/** 予定の金額と、その内訳。500円 × 2 = 1,000円 */
export function AmountText({ purchase }: { purchase: Pick<Buying, "qty" | "item"> }) {
  const { item, qty } = purchase;
  const amount = plannedAmount(purchase);
  if (amount === null) return `価格未入力 × ${qty}`;
  return qty === 1 ? formatYen(amount) : `${formatYen(item.price)} × ${qty} = ${formatYen(amount)}`;
}
