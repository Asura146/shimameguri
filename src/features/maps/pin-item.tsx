"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { FieldError } from "@/components/ui/field";
import type { Buying } from "@/features/purchases/api";
import { PRIORITY_LABELS, statusText } from "@/features/purchases/labels";
import { plannedAmount } from "@/features/purchases/summary";
import { useRecord } from "@/features/purchases/use-record";

/** 吹き出しに出す頒布物1つ。未購入のものは、その場で購入済にできる。 */
export function PinItem({
  eventId,
  purchase,
  recordable,
  isErrand,
}: {
  eventId: string;
  purchase: Buying;
  /** 記録できるか。 */
  recordable: boolean;
  /** 頼まれたお使いか。 */
  isErrand: boolean;
}) {
  const { item, priority, status } = purchase;
  const { recording, error, record } = useRecord(eventId, purchase, isErrand);
  // 戻すと支払額が消えるので、「元に戻す」は、この吹き出しで記録した直後だけ出す。
  const [justBought, setJustBought] = useState(false);

  return (
    <li className="flex flex-col gap-1 break-words">
      <span>
        {item.title}({PRIORITY_LABELS[priority]})
      </span>
      <span role="status" className="font-bold">
        {statusText(purchase)}
      </span>
      {recordable && status === "planned" && (
        <Button
          aria-label={`${item.title}を購入済にする`}
          disabled={recording}
          onClick={() => {
            setJustBought(true);
            // 支払額は予定の金額で埋める。違ったときは、サークルかお使いの画面で直してもらう。
            void record({ status: "bought", paidAmount: plannedAmount(purchase) });
          }}
        >
          購入済にする
        </Button>
      )}
      {recordable && status === "bought" && justBought && (
        <Button
          aria-label={`${item.title}を未購入に戻す`}
          disabled={recording}
          onClick={() => void record({ status: "planned", paidAmount: null })}
          variant="outline"
        >
          元に戻す
        </Button>
      )}
      <FieldError>{error}</FieldError>
    </li>
  );
}
