"use client";

import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import type { EventDetail } from "@/features/events/api";
import { useShowDay } from "@/features/events/selected-day";
import { cn } from "@/lib/utils";
import { canEdit } from "@/server/group-rules";
import type { VenueMap } from "./api";
import { mapsInDay, pagesOf } from "./shown-maps";

/** サークルの画面に置く、マップの位置へのリンク。ピンが無ければ、置く画面を開く。 */
export function PinLinks({ event, exhibit, maps }: { event: EventDetail; exhibit: { id: string; dayId: string }; maps: VenueMap[] }) {
  const showDay = useShowDay(event);
  const pages = pagesOf(mapsInDay(maps, exhibit.dayId));
  if (pages.length === 0) return null;
  const pinned = pages.filter(({ pins }) => pins.some(({ exhibitId }) => exhibitId === exhibit.id));
  // 別の日を選んだままだと、開いた先でこの配置のピンが出ない。
  const onClick = () => showDay(exhibit.dayId);
  const base = `/events/${event.id}/map?exhibit=${exhibit.id}`;
  const className = cn(buttonVariants({ variant: "outline" }));
  if (pinned.length === 0) {
    if (!canEdit(event.role)) return null;
    return (
      <Link href={`${base}&place=1`} onClick={onClick} className={className}>
        マップにピンを置く
      </Link>
    );
  }
  return pinned.map(({ imageId, map, pageNo }) => (
    <Link key={imageId} href={`${base}&page=${imageId}`} onClick={onClick} className={className}>
      <span className="truncate">
        マップで見る{pinned.length > 1 && `(${map.name}${map.pageCount > 1 ? ` ${pageNo}ページ` : ""})`}
      </span>
    </Link>
  ));
}
