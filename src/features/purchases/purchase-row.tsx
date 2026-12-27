"use client";

import Link from "next/link";
import type { FormEvent } from "react";
import { inputClass } from "@/components/form-parts";
import { formatYen, parseYen } from "@/features/events/format";
import { BUDGET_MAX } from "@/server/event-rules";
import { PURCHASE_STATUSES } from "@/server/item-rules";
import type { Purchase, PurchaseRecord } from "./api";
import { AmountText } from "./amount-text";
import { KIND_LABELS, PRIORITY_LABELS, STATUS_LABELS } from "./labels";
import { plannedAmount } from "./summary";
import { useRecord } from "./use-record";

/** 頒布物1つ。購入状況と支払額を、その場で記録できる。 */
export function PurchaseRow({
  eventId,
  circleId,
  purchase,
  onRecorded,
}: {
  eventId: string;
  circleId: string;
  purchase: Purchase;
  /** 記録できたあとに呼ぶ。読み直して、集計にも反映させる。 */
  onRecorded: () => void;
}) {
  const { item, priority } = purchase;
  const { status, paidAmount, sending, error, setError, record } = useRecord(eventId, purchase, onRecorded);
  const amount = plannedAmount(purchase);

  const savePaid = (submit: FormEvent<HTMLFormElement>) => {
    submit.preventDefault();
    const paid = parseYen(String(new FormData(submit.currentTarget).get("paid")));
    if (paid === undefined) setError(`支払額は、${formatYen(BUDGET_MAX)}までの数字で入力してください`);
    else record({ status: "bought", paidAmount: paid });
  };

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="font-bold break-words">{item.title}</p>
          <p className="text-sm">
            {KIND_LABELS[item.kind]}・{PRIORITY_LABELS[priority]}
          </p>
          <p className="text-sm">
            <AmountText purchase={purchase} />
          </p>
        </div>
        <Link
          href={`/events/${eventId}/circles/${circleId}/items/${item.id}/edit`}
          aria-label={`${item.title}を編集`}
          className="-my-2 flex min-h-11 shrink-0 items-center font-bold text-accent"
        >
          編集
        </Link>
      </div>
      <select
        aria-label={`${item.title}の購入状況`}
        value={status}
        disabled={sending}
        onChange={(change) => {
          const next = change.target.value as PurchaseRecord["status"];
          // 支払額は予定の金額で埋めておき、違ったときだけ直してもらう。
          record({ status: next, paidAmount: next === "bought" ? amount : null });
        }}
        className={inputClass}
      >
        {PURCHASE_STATUSES.map((value) => (
          <option key={value} value={value}>
            {STATUS_LABELS[value]}
          </option>
        ))}
      </select>
      {status === "bought" && (
        // 記録した額が変わったら、入力欄もその額に作り直す。
        <form key={paidAmount} onSubmit={savePaid} className="flex items-end gap-2">
          <label className="flex min-w-0 flex-1 flex-col gap-1 text-sm font-bold">
            支払額(合計)
            <input
              name="paid"
              defaultValue={paidAmount?.toString()}
              inputMode="numeric"
              placeholder="未入力"
              disabled={sending}
              className={inputClass}
            />
          </label>
          <button
            type="submit"
            disabled={sending}
            className="min-h-12 shrink-0 rounded-xl border border-foreground/40 bg-white px-4 font-bold disabled:opacity-60"
          >
            支払額を保存
          </button>
        </form>
      )}
      <p role="alert" className="text-red-700 empty:hidden">
        {error}
      </p>
    </div>
  );
}
