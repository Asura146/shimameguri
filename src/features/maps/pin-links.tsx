"use client";

import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import type { Errand } from "@/features/errands/api";
import { isAccepted } from "@/features/errands/in-day";
import type { EventDetail } from "@/features/events/api";
import { useShowDay } from "@/features/events/selected-day";
import { cn } from "@/lib/utils";
import { canEdit } from "@/server/group-rules";
import type { VenueMap } from "./api";
import { mapsInDay, pagesOf } from "./shown-maps";
import { errandDayId } from "./spots";

/** マップの位置へのリンク。ピンが無ければ、置く画面を開く。dayId が null のもの(自分のイベントに無い日のお使い)は、全日共通のマップにだけ置ける。 */
export function PinLinks({
  event,
  exhibit,
  maps,
}: {
  event: EventDetail;
  exhibit: { id: string; dayId: string | null };
  maps: VenueMap[];
}) {
  const showDay = useShowDay(event);
  const pages = pagesOf(exhibit.dayId ? mapsInDay(maps, exhibit.dayId) : maps.filter(({ dayId }) => dayId === null));
  if (pages.length === 0) return null;
  const pinned = pages.filter(({ pins }) => pins.some(({ exhibitId }) => exhibitId === exhibit.id));
  // 別の日を選んだままだと、開いた先でこの配置のピンが出ない。
  const onClick = () => showDay(exhibit.dayId);
  const base = `/events/${event.id}/map?exhibit=${exhibit.id}`;
  const className = cn(buttonVariants({ variant: "outline" }));
  if (pinned.length === 0) {
    if (!canEdit(event.role)) return null;
    return (
      // 全日程を選んでいるときに、ほかの日のマップが先に開かないよう、ページも渡す。
      <Link href={`${base}&page=${pages[0].imageId}&place=1`} onClick={onClick} className={className}>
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

/** 同じ配置のお使いのカードに置く、自分のマップの位置へのリンク。承諾するまでは出さない。 */
export function ErrandPinLinks({ event, errands, maps }: { event: EventDetail; errands: Errand[]; maps: VenueMap[] }) {
  const errand = errands.find(isAccepted);
  if (!errand) return null;
  return (
    <div className="flex flex-col gap-2 pb-3 empty:hidden">
      <PinLinks event={event} exhibit={{ id: errand.item.exhibitId, dayId: errandDayId(errand, event.days) }} maps={maps} />
    </div>
  );
}
