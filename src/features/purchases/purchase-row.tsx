"use client";

import Link from "next/link";
import type { FormEvent } from "react";
import { TextField } from "@/components/form-parts";
import { Button, buttonVariants } from "@/components/ui/button";
import { FieldError } from "@/components/ui/field";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { formatYen, parseYen } from "@/features/events/format";
import { Thumbnail } from "@/features/images/thumbnail";
import { cn } from "@/lib/utils";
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
  editable,
}: {
  eventId: string;
  circleId: string;
  purchase: Purchase;
  /** 編集と記録ができるか。 */
  editable: boolean;
}) {
  const { item, priority, status, paidAmount } = purchase;
  const { recording, error, setError, record } = useRecord(eventId, purchase);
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
        {item.imageId && <Thumbnail eventId={eventId} imageId={item.imageId} alt={`${item.title}の画像`} />}
        <div className="min-w-0 flex-1">
          <p className="font-bold break-words">{item.title}</p>
          <p className="text-sm">
            {KIND_LABELS[item.kind]}・{PRIORITY_LABELS[priority]}
          </p>
          <p className="text-sm">
            <AmountText purchase={purchase} />
          </p>
          {!editable && (
            <p className="text-sm font-bold">
              {STATUS_LABELS[status]}
              {status === "bought" && `(支払額 ${paidAmount === null ? "未入力" : formatYen(paidAmount)})`}
            </p>
          )}
        </div>
        {editable && (
          <Link
            href={`/events/${eventId}/circles/${circleId}/items/${item.id}/edit`}
            aria-label={`${item.title}を編集`}
            className={cn(buttonVariants({ variant: "link", size: "inline" }), "-my-2")}
          >
            編集
          </Link>
        )}
      </div>
      {editable && (
        <NativeSelect
          aria-label={`${item.title}の購入状況`}
          value={status}
          disabled={recording}
          onChange={(change) => {
            const next = change.target.value as PurchaseRecord["status"];
            // 支払額は予定の金額で埋めておき、違ったときだけ直してもらう。
            record({ status: next, paidAmount: next === "bought" ? amount : null });
          }}
        >
          {PURCHASE_STATUSES.map((value) => (
            <NativeSelectOption key={value} value={value}>
              {STATUS_LABELS[value]}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      )}
      {editable && status === "bought" && (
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
    </div>
  );
}
