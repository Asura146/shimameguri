"use client";

import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { RequestLink } from "@/features/errands/request-link";
import type { EventDetail } from "@/features/events/api";
import { Thumbnail } from "@/features/images/thumbnail";
import { cn } from "@/lib/utils";
import { canEdit } from "@/server/group-rules";
import type { Purchase } from "./api";
import { AmountText } from "./amount-text";
import { KIND_LABELS, PRIORITY_LABELS, statusText } from "./labels";
import { RecordFields } from "./record-fields";
import { isMine } from "./summary";

/** 頒布物1つ。購入状況と支払額を、その場で記録できる。お使いを承諾した人がいる間は、その人の記録を見るだけにする。 */
export function PurchaseRow({ event, circleId, purchase }: { event: EventDetail; circleId: string; purchase: Purchase }) {
  const { item, priority } = purchase;
  const editable = canEdit(event.role);
  const recordable = editable && isMine(purchase);

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-start justify-between gap-4">
        {item.imageId && <Thumbnail eventId={event.id} imageId={item.imageId} alt={`${item.title}の画像`} />}
        <div className="min-w-0 flex-1">
          <p className="font-bold break-words">{item.title}</p>
          <p className="text-sm">
            {KIND_LABELS[item.kind]}・{PRIORITY_LABELS[priority]}
          </p>
          <p className="text-sm">
            <AmountText purchase={purchase} />
          </p>
          {!recordable && <p className="text-sm font-bold">{statusText(purchase)}</p>}
        </div>
        {editable && (
          <Link
            href={`/events/${event.id}/circles/${circleId}/items/${item.id}/edit`}
            aria-label={`${item.title}を編集`}
            className={cn(buttonVariants({ variant: "link", size: "inline" }), "-my-2")}
          >
            編集
          </Link>
        )}
      </div>
      {recordable && <RecordFields eventId={event.id} purchase={purchase} />}
      {editable && <RequestLink event={event} purchase={purchase} />}
    </div>
  );
}
