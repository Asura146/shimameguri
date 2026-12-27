"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import type { EventDetail } from "@/features/events/api";
import { formatDate } from "@/features/events/format";
import { LoadStatus, StaleNotice } from "@/features/events/load-status";
import { discardLoaded, useLoad } from "@/features/events/use-load";
import type { Purchase } from "@/features/purchases/api";
import { PurchaseRow } from "@/features/purchases/purchase-row";
import { cn } from "@/lib/utils";
import { type CircleDetail, circleKey, loadCircle, loadCircles } from "./api";
import { SpaceText } from "./space-text";

export function CirclePage() {
  const { eventId, circleId } = useParams<{ eventId: string; circleId: string }>();
  const { state, retry } = useLoad(loadCircle, circleKey(eventId, circleId));
  if (state.status !== "ready") {
    return <LoadStatus status={state.status} retry={retry} target="サークル" listHref={`/events/${eventId}`} />;
  }
  return (
    <>
      {state.stale && <StaleNotice retry={retry} />}
      <Detail
        {...state.data}
        onRecorded={() => {
          discardLoaded(loadCircles);
          retry();
        }}
      />
    </>
  );
}

function Detail({
  event,
  circle,
  purchases,
  onRecorded,
}: {
  event: EventDetail;
  circle: CircleDetail;
  purchases: Purchase[];
  onRecorded: () => void;
}) {
  return (
    <>
      <div className="flex items-start justify-between gap-4">
        <h1 className="min-w-0 text-2xl font-bold break-words">{circle.name}</h1>
        <Link
          href={`/events/${event.id}/circles/${circle.id}/edit`}
          className={cn(buttonVariants({ variant: "link", size: "inline" }), "-my-1.5")}
        >
          編集
        </Link>
      </div>
      {circle.authors.length > 0 && (
        <ul aria-label="著者">
          {circle.authors.map(({ name, xHandle }, index) => (
            <li key={index} className="flex min-h-11 flex-wrap items-center gap-x-3">
              {name && <span className="min-w-0 break-words">{name}</span>}
              {xHandle && (
                <a
                  href={`https://x.com/${xHandle}`}
                  target="_blank"
                  rel="noreferrer"
                  className={buttonVariants({ variant: "link", size: "inline" })}
                >
                  X: @{xHandle}
                </a>
              )}
            </li>
          ))}
        </ul>
      )}
      <ul aria-label="配置" className="flex flex-col gap-3">
        {circle.exhibits.map((exhibit) => {
          const day = event.days.find(({ id }) => id === exhibit.dayId);
          const rows = purchases.filter(({ item }) => item.exhibitId === exhibit.id);
          return (
            <li key={exhibit.id}>
              <Card className="gap-1 px-4">
                {day && (
                  <span className="text-sm">
                    {event.days.length > 1 && `${day.label} `}
                    {formatDate(day.date)}
                  </span>
                )}
                <span className="text-2xl font-bold break-words">
                  <SpaceText {...exhibit} />
                </span>
                {exhibit.visitOrder !== null && <span>巡回順: {exhibit.visitOrder}</span>}
                {exhibit.memo && <p className="break-words whitespace-pre-wrap">{exhibit.memo}</p>}
                {rows.length > 0 && (
                  <ul aria-label="頒布物" className="mt-2 flex flex-col">
                    {rows.map((purchase) => (
                      <li key={purchase.id} className="border-t py-3">
                        <PurchaseRow eventId={event.id} circleId={circle.id} purchase={purchase} onRecorded={onRecorded} />
                      </li>
                    ))}
                  </ul>
                )}
                <Link
                  href={`/events/${event.id}/circles/${circle.id}/items/new?exhibit=${exhibit.id}`}
                  className={cn(buttonVariants({ variant: "outline" }), "mt-2")}
                >
                  頒布物を追加
                </Link>
              </Card>
            </li>
          );
        })}
      </ul>
    </>
  );
}
