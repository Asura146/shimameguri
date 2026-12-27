"use client";

import { formatYen } from "@/features/events/format";
import { AmountText } from "@/features/purchases/amount-text";
import type { Purchase } from "@/features/purchases/api";
import { PRIORITY_LABELS, STATUS_LABELS } from "@/features/purchases/labels";
import { plannedAmount } from "@/features/purchases/summary";
import { useRecord } from "@/features/purchases/use-record";

const buttonClass = "min-h-16 rounded-xl text-lg font-bold disabled:opacity-60";

/** 買う物1つ。大きなボタンで、購入済か売切を記録する。 */
export function TodayRow({
  eventId,
  purchase,
  onRecord,
  onRecorded,
}: {
  eventId: string;
  purchase: Purchase;
  /** 記録を始めるときに呼ぶ。 */
  onRecord: () => void;
  /** 記録できたあとに呼ぶ。 */
  onRecorded: () => void;
}) {
  const { item, priority } = purchase;
  const { status, paidAmount, sending, error, record } = useRecord(eventId, purchase, onRecorded);

  const change = (next: Purchase["status"]) => {
    onRecord();
    // 支払額は予定の金額で埋める。違ったときは、購入リストかサークルの画面で直してもらう。
    record({ status: next, paidAmount: next === "bought" ? plannedAmount(purchase) : null });
  };

  return (
    <div className="flex flex-col gap-2">
      <div>
        <p className="text-lg font-bold break-words">{item.title}</p>
        <p>
          <AmountText purchase={purchase} />・{PRIORITY_LABELS[priority]}
        </p>
      </div>
      {status === "planned" ? (
        <div className="grid grid-cols-2 gap-3">
          <button
            type="button"
            aria-label={`${item.title}を購入済にする`}
            disabled={sending}
            onClick={() => change("bought")}
            className={`${buttonClass} bg-accent text-white`}
          >
            {STATUS_LABELS.bought}
          </button>
          <button
            type="button"
            aria-label={`${item.title}を売切にする`}
            disabled={sending}
            onClick={() => change("sold_out")}
            className={`${buttonClass} border border-foreground/40 bg-white`}
          >
            {STATUS_LABELS.sold_out}
          </button>
        </div>
      ) : (
        // ボタンと同じ高さにして、押したあとに下の行が動かないようにする。
        <div className="flex min-h-16 items-center justify-between gap-3 rounded-xl bg-background px-4">
          <p role="status" className="font-bold">
            {STATUS_LABELS[status]}
            {status === "bought" && (
              <span className="block text-sm font-normal">
                {paidAmount === null ? "支払額は未入力" : `支払額 ${formatYen(paidAmount)}`}
              </span>
            )}
          </p>
          <button
            type="button"
            aria-label={`${item.title}を未購入に戻す`}
            disabled={sending}
            onClick={() => change("planned")}
            className="min-h-16 shrink-0 px-2 font-bold text-accent disabled:opacity-60"
          >
            元に戻す
          </button>
        </div>
      )}
      <p role="alert" className="text-red-700 empty:hidden">
        {error}
      </p>
    </div>
  );
}
