"use client";

import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { BatchLink } from "@/features/errands/request-link";
import { useEventParams } from "@/features/events/event-params";
import { formatDate } from "@/features/events/format";
import { LoadStatus, StaleNotice } from "@/features/events/load-status";
import { CopyCircle } from "@/features/groups/copy-circle";
import { MenuImages } from "@/features/images/menu-images";
import { Thumbnail } from "@/features/images/thumbnail";
import { ImpulseRow } from "@/features/impulse/impulse-list";
import { PinLinks } from "@/features/maps/pin-links";
import { SyncStatus } from "@/features/offline/sync-status";
import { useCircle } from "@/features/offline/use-records";
import { PurchaseRow } from "@/features/purchases/purchase-row";
import { cn } from "@/lib/utils";
import { canEdit } from "@/server/group-rules";
import type { CircleView } from "./api";
import { missingIn } from "./missing";
import { MissingTags } from "./missing-tags";
import { SpaceText } from "./space-text";

export function CirclePage() {
  const { eventId, circleId } = useEventParams();
  const { state, retry } = useCircle(eventId, circleId);
  if (state.status !== "ready") {
    return <LoadStatus status={state.status} retry={retry} target="サークル" listHref={`/events/${eventId}`} />;
  }
  return (
    <>
      {state.stale && <StaleNotice retry={retry} />}
      <Detail {...state.data} reload={retry} />
    </>
  );
}

function Detail({ event, circle, purchases, impulses, maps, reload }: CircleView & { reload: () => void }) {
  const editable = canEdit(event.role);
  const missingOf = missingIn({ purchases, maps });
  return (
    <>
      <div className="flex items-start justify-between gap-4">
        <div className="flex min-w-0 items-center gap-3">
          {circle.iconImageId && (
            <Thumbnail
              eventId={event.id}
              imageId={circle.iconImageId}
              alt={`${circle.name}のアイコン`}
              className="size-14 rounded-full"
            />
          )}
          <h1 className="min-w-0 text-2xl font-bold break-words">{circle.name}</h1>
        </div>
        {editable && (
          <Link
            href={`/events/${event.id}/circles/${circle.id}/edit`}
            className={cn(buttonVariants({ variant: "link", size: "inline" }), "-my-1.5")}
          >
            編集
          </Link>
        )}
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
      <SyncStatus />
      <ul aria-label="配置" className="flex flex-col gap-3">
        {circle.exhibits.map((exhibit) => {
          const day = event.days.find(({ id }) => id === exhibit.dayId);
          const rows = purchases.filter(({ item }) => item.exhibitId === exhibit.id);
          const linked = impulses.filter(({ exhibitId }) => exhibitId === exhibit.id);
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
                {editable && <MissingTags names={missingOf(exhibit)} />}
                {exhibit.visitOrder !== null && <span>巡回順: {exhibit.visitOrder}</span>}
                {exhibit.memo && <p className="break-words whitespace-pre-wrap">{exhibit.memo}</p>}
                <PinLinks event={event} exhibit={exhibit} maps={maps} />
                <MenuImages
                  eventId={event.id}
                  exhibitId={exhibit.id}
                  imageIds={exhibit.menuImageIds}
                  circleName={circle.name}
                  editable={editable}
                  reload={reload}
                />
                {rows.length > 0 && (
                  <ul aria-label="頒布物" className="mt-2 flex flex-col">
                    {rows.map((purchase) => (
                      <li key={purchase.id} className="border-t py-3">
                        <PurchaseRow event={event} circleId={circle.id} purchase={purchase} />
                      </li>
                    ))}
                  </ul>
                )}
                {editable && <BatchLink event={event} circleId={circle.id} exhibitId={exhibit.id} purchases={rows} />}
                {linked.length > 0 && (
                  <ul aria-label="突発購入" className="mt-2 flex flex-col">
                    {linked.map((impulse) => (
                      <li key={impulse.id} className="border-t py-3">
                        <ImpulseRow
                          eventId={event.id}
                          impulse={impulse}
                          editable={editable}
                          detail={["突発購入", purchases.find(({ item }) => item.id === impulse.itemId)?.item.title]
                            .filter(Boolean)
                            .join("・")}
                        />
                      </li>
                    ))}
                  </ul>
                )}
                {editable && (
                  <Link
                    href={`/events/${event.id}/circles/${circle.id}/items/new?exhibit=${exhibit.id}`}
                    className={cn(buttonVariants({ variant: "outline" }), "mt-2")}
                  >
                    頒布物を追加
                  </Link>
                )}
              </Card>
            </li>
          );
        })}
      </ul>
      {event.shared && <CopyCircle event={event} circleId={circle.id} purchases={purchases} />}
    </>
  );
}
