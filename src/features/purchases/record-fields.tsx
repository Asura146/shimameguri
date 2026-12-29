"use client";

import type { FormEvent } from "react";
import { TextField } from "@/components/form-parts";
import { Button } from "@/components/ui/button";
import { FieldError } from "@/components/ui/field";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { formatYen, parseYen } from "@/features/events/format";
import { BUDGET_MAX } from "@/server/event-rules";
import { PURCHASE_STATUSES } from "@/server/item-rules";
import type { Buying, PurchaseRecord } from "./api";
import { STATUS_LABELS } from "./labels";
import { plannedAmount } from "./summary";
import { useRecord } from "./use-record";

/** 購入状況と支払額の入力欄。選ぶとその場で記録する。頼まれたお使いなら isErrand を渡す。 */
export function RecordFields({
  eventId,
  purchase,
  isErrand,
}: {
  eventId: string;
  purchase: Buying;
  isErrand?: boolean;
}) {
  const { item, status, paidAmount } = purchase;
  const { recording, error, setError, record } = useRecord(eventId, purchase, isErrand);

  const savePaid = (submit: FormEvent<HTMLFormElement>) => {
    submit.preventDefault();
    const paid = parseYen(String(new FormData(submit.currentTarget).get("paid")));
    if (paid === undefined) setError(`支払額は、${formatYen(BUDGET_MAX)}までの数字で入力してください`);
    else record({ status: "bought", paidAmount: paid });
  };

  return (
    <>
      <NativeSelect
        aria-label={`${item.title}の購入状況`}
        value={status}
        disabled={recording}
        onChange={(change) => {
          const next = change.target.value as PurchaseRecord["status"];
          // 支払額は予定の金額で埋めておき、違ったときだけ直してもらう。
          record({ status: next, paidAmount: next === "bought" ? plannedAmount(purchase) : null });
        }}
      >
        {PURCHASE_STATUSES.map((value) => (
          <NativeSelectOption key={value} value={value}>
            {STATUS_LABELS[value]}
          </NativeSelectOption>
        ))}
      </NativeSelect>
      {status === "bought" && (
        // 記録した額が変わったら、入力欄もその額に作り直す。
        <form key={paidAmount} onSubmit={savePaid} className="flex items-end gap-2">
          <TextField
            label="支払額(合計)"
            name="paid"
            defaultValue={paidAmount?.toString()}
            inputMode="numeric"
            placeholder="未入力"
            disabled={recording}
          />
          <Button type="submit" variant="outline" disabled={recording}>
            支払額を保存
          </Button>
        </form>
      )}
      <FieldError>{error}</FieldError>
    </>
  );
}
