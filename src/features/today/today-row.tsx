"use client";

import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { FieldError } from "@/components/ui/field";
import { formatYen } from "@/features/events/format";
import { Thumbnail } from "@/features/images/thumbnail";
import { AmountText } from "@/features/purchases/amount-text";
import type { Buying } from "@/features/purchases/api";
import { PRIORITY_LABELS, STATUS_LABELS } from "@/features/purchases/labels";
import { plannedAmount } from "@/features/purchases/summary";
import { useRecord } from "@/features/purchases/use-record";

/** 買う物1つ。大きなボタンで、購入済か売切を記録する。 */
export function TodayRow({
  eventId,
  purchase,
  editable,
  isErrand,
  imageEventId = eventId,
  children,
  onRecord,
}: {
  eventId: string;
  purchase: Buying;
  /** 記録できるか。 */
  editable: boolean;
  /** 頼まれたお使いか。 */
  isErrand?: boolean;
  /** 画像のあるイベント。お使いでは、依頼者のもの。 */
  imageEventId?: string;
  /** 金額の下に足す説明。 */
  children?: ReactNode;
  /** 記録を始めるときに呼ぶ。 */
  onRecord: () => void;
}) {
  const { item, priority, status, paidAmount } = purchase;
  const { recording, error, record } = useRecord(eventId, purchase, isErrand);

  const change = (next: Buying["status"]) => {
    onRecord();
    // 支払額は予定の金額で埋める。違ったときは、購入リストかサークルの画面で直してもらう。
    record({ status: next, paidAmount: next === "bought" ? plannedAmount(purchase) : null });
  };

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-start gap-4">
        {item.imageId && <Thumbnail eventId={imageEventId} imageId={item.imageId} alt={`${item.title}の画像`} />}
        <div className="min-w-0">
          <p className="text-lg font-bold break-words">{item.title}</p>
          <p>
            <AmountText purchase={purchase} />・{PRIORITY_LABELS[priority]}
          </p>
          {children}
        </div>
      </div>
      {!editable ? null : status === "planned" ? (
        <div className="grid grid-cols-2 gap-3">
          <Button aria-label={`${item.title}を購入済にする`} disabled={recording} onClick={() => change("bought")} size="lg">
            {STATUS_LABELS.bought}
          </Button>
          <Button
            aria-label={`${item.title}を売切にする`}
            disabled={recording}
            onClick={() => change("sold_out")}
            variant="outline"
            size="lg"
          >
            {STATUS_LABELS.sold_out}
          </Button>
        </div>
      ) : (
        // ボタンと同じ高さにして、押したあとに下の行が動かないようにする。
        <div className="flex min-h-16 items-center justify-between gap-3 rounded-lg bg-muted px-4">
          <p role="status" className="font-bold">
            {STATUS_LABELS[status]}
            {status === "bought" && (
              <span className="block text-sm font-normal">
                {paidAmount === null ? "支払額は未入力" : `支払額 ${formatYen(paidAmount)}`}
              </span>
            )}
          </p>
          <Button
            aria-label={`${item.title}を未購入に戻す`}
            disabled={recording}
            onClick={() => change("planned")}
            variant="link"
            className="min-h-16 px-2"
          >
            元に戻す
          </Button>
        </div>
      )}
      <FieldError>{error}</FieldError>
    </div>
  );
}
