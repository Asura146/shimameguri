import { formatDate, formatYen, today } from "@/features/events/format";
import type { Account, PaymentChange } from "./api";

/** 残りの金額を、見ている人がどうするか。もらい過ぎたときは、受託者が返す。 */
export function balanceText({ balance, isAssignee }: Pick<Account, "balance" | "isAssignee">) {
  if (balance === 0) return "残りはありません";
  const amount = formatYen(Math.abs(balance));
  if (balance > 0) return `${amount}を${isAssignee ? "受け取る" : "渡す"}`;
  return `${amount}を${isAssignee ? "返す" : "返してもらう"}`;
}

const paymentText = (status: PaymentChange["statusBefore"], amount: number | null) => {
  if (status !== "bought") return "購入なし";
  return amount === null ? "支払額未入力" : formatYen(amount);
};

/** 支払額の変更。1,000円 → 1,200円 */
export const changeText = ({ statusBefore, amountBefore, statusAfter, amountAfter }: Omit<PaymentChange, "id" | "title" | "createdAt">) =>
  `${paymentText(statusBefore, amountBefore)} → ${paymentText(statusAfter, amountAfter)}`;

/** この端末の時刻で、12/30(水) 10:05 */
export function formatTime(value: string) {
  const date = new Date(value);
  return `${formatDate(today(date))} ${date.getHours()}:${String(date.getMinutes()).padStart(2, "0")}`;
}

/** 変更と、取り消した精算を、新しいものから並べる。残っている精算は、履歴の外にいつも出す。 */
export function historyOf({ changes, settlements }: Pick<Account, "changes" | "settlements">) {
  return [
    ...changes.map((change) => ({ kind: "change" as const, at: change.createdAt, id: change.id, change })),
    ...settlements.flatMap((settlement) =>
      settlement.cancelledAt ? [{ kind: "cancelled" as const, at: settlement.cancelledAt, id: settlement.id, settlement }] : [],
    ),
  ].toSorted((a, b) => Date.parse(b.at) - Date.parse(a.at));
}
