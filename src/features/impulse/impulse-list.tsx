"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import type { LoadedEvent } from "@/features/circles/api";
import { SpaceText } from "@/features/circles/space-text";
import { formatYen } from "@/features/events/format";
import { useSelectedDay } from "@/features/events/selected-day";
import { Thumbnail } from "@/features/images/thumbnail";
import { useImpulseEntries } from "@/features/offline/use-records";
import { cn } from "@/lib/utils";
import { canEdit } from "@/server/group-rules";
import type { Impulse } from "./api";
import { impulsesInDay } from "./in-day";

/** 選んだ開催日の突発購入。1件も無ければ何も出さない。 */
export function ImpulseList({ event, exhibits, purchases, impulses }: Omit<LoadedEvent, "maps" | "errands" | "readAt">) {
  const day = useSelectedDay(event);
  const shown = impulsesInDay(impulses, event.days, day);
  if (shown.length === 0) return null;
  return (
    <section className="flex flex-col gap-3">
      <h2 className="font-bold">突発購入 {shown.length}件</h2>
      <Card className="gap-0 px-4 py-0">
        <ul>
          {shown.map((impulse) => {
            const exhibit = exhibits.find(({ id }) => id === impulse.exhibitId);
            const item = purchases.find((purchase) => purchase.item.id === impulse.itemId)?.item;
            const dayLabel = event.days.find(({ id }) => id === impulse.dayId)?.label ?? "開催日なし";
            return (
              <li key={impulse.id} className="border-t py-3 first:border-t-0">
                <ImpulseRow
                  eventId={event.id}
                  impulse={impulse}
                  editable={canEdit(event.role)}
                  detail={
                    <>
                      {!day && event.days.length > 1 && <span className="block">{dayLabel}</span>}
                      {exhibit && (
                        <span className="block">
                          <SpaceText {...exhibit} /> {exhibit.circle.name}
                          {item && `「${item.title}」`}
                        </span>
                      )}
                    </>
                  }
                />
              </li>
            );
          })}
        </ul>
      </Card>
    </section>
  );
}

/** 突発購入1つ。detail は、紐づけた先など。 */
export function ImpulseRow({
  eventId,
  impulse,
  editable,
  detail,
}: {
  eventId: string;
  impulse: Impulse;
  editable: boolean;
  detail?: ReactNode;
}) {
  const { id, place, amount, imageId } = impulse;
  // まだサーバに無いものは編集できない。
  const waiting = useImpulseEntries()?.some((entry) => entry.id === id && entry.state === "waiting");
  return (
    <div className="flex items-start justify-between gap-4">
      {imageId && <Thumbnail eventId={eventId} imageId={imageId} alt={`突発購入「${place}」の写真`} />}
      <div className="min-w-0 flex-1">
        <p className="font-bold break-words">{place}</p>
        <p>{formatYen(amount)}</p>
        {detail && <div className="text-sm break-words">{detail}</div>}
      </div>
      {waiting ? (
        <span className="shrink-0 text-sm">同期待ち</span>
      ) : (
        editable && (
          <Link
            href={`/events/${eventId}/impulse/${id}`}
            aria-label={`突発購入「${place}」を編集`}
            className={cn(buttonVariants({ variant: "link", size: "inline" }), "-my-2")}
          >
            編集
          </Link>
        )
      )}
    </div>
  );
}
