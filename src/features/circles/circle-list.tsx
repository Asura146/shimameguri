"use client";

import Link from "next/link";
import { SelectField } from "@/components/form-parts";
import { buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { NativeSelectOption } from "@/components/ui/native-select";
import type { EventDetail } from "@/features/events/api";
import { useSelectedDay } from "@/features/events/selected-day";
import { EventImage } from "@/features/images/event-image";
import type { VenueMap } from "@/features/maps/api";
import type { Purchase } from "@/features/purchases/api";
import { isMine, priorityRanks } from "@/features/purchases/summary";
import { cn } from "@/lib/utils";
import { canEdit } from "@/server/group-rules";
import type { ListedExhibit } from "./api";
import { arrange, hallsOf, type SortKey } from "./arrange";
import { missingIn } from "./missing";
import { MissingTags } from "./missing-tags";
import { SpaceText } from "./space-text";

export type Filter = { search: string; sort: SortKey; hall: string };
export const NO_FILTER: Filter = { search: "", sort: "space", hall: "" };

/** イベントの画面に置く、選んだ開催日のサークル。 */
export function CircleList({
  event,
  exhibits,
  purchases,
  maps,
  filter,
  changeFilter,
}: {
  event: EventDetail;
  exhibits: ListedExhibit[];
  purchases: Purchase[];
  maps: VenueMap[];
  filter: Filter;
  changeFilter: (change: Partial<Filter>) => void;
}) {
  const day = useSelectedDay(event);
  const { search, sort } = filter;

  const days = day ? [day] : event.days;
  const dayIds = days.map(({ id }) => id);
  const inDays = exhibits.filter((exhibit) => dayIds.includes(exhibit.dayId));
  const halls = hallsOf(inDays);
  // 選んだホールが、切り替えた日に無ければ絞り込まない。
  const hall = halls.includes(filter.hall) ? filter.hall : "";
  const shown = arrange(inDays, { dayIds, hall, search, sort, ranks: priorityRanks(purchases.filter(isMine)) });

  const missingOf = missingIn({ purchases, maps });

  return (
    <>
      {canEdit(event.role) && (
        <>
          <Link href={`/events/${event.id}/circles/new`} className={buttonVariants()}>
            サークルを登録する
          </Link>
          <Link href={`/events/${event.id}/import`} className={cn(buttonVariants({ variant: "outline" }))}>
            お品書きから取り込む
          </Link>
        </>
      )}
      {inDays.length === 0 ? (
        <p>{day && event.days.length > 1 ? `${day.label}のサークルは、まだありません。` : "まだサークルがありません。"}</p>
      ) : (
        <>
          <Input
            type="search"
            aria-label="サークルを探す"
            placeholder="名前・著者名・X ID・スペースで探す"
            value={search}
            onChange={(change) => changeFilter({ search: change.target.value })}
          />
          <div className="grid grid-cols-2 gap-3">
            <SelectField
              label="並び順"
              value={sort}
              onChange={(change) => changeFilter({ sort: change.target.value as SortKey })}
            >
              <NativeSelectOption value="space">スペース順</NativeSelectOption>
              {canEdit(event.role) && <NativeSelectOption value="visit">巡回順</NativeSelectOption>}
              <NativeSelectOption value="priority">優先度順</NativeSelectOption>
            </SelectField>
            {halls.length > 0 && (
              <SelectField label="ホール" value={hall} onChange={(change) => changeFilter({ hall: change.target.value })}>
                <NativeSelectOption value="">すべて</NativeSelectOption>
                {halls.map((name) => (
                  <NativeSelectOption key={name}>{name}</NativeSelectOption>
                ))}
              </SelectField>
            )}
          </div>
          <p role="status">{shown.length === 0 ? "条件に合うサークルがありません" : `${shown.length}件`}</p>
          {days.map(({ id, label }) => {
            const rows = shown.filter((exhibit) => exhibit.dayId === id);
            if (rows.length === 0) return null;
            return (
              <section key={id} className="flex flex-col gap-3">
                {days.length > 1 && <h3 className="font-bold">{label}</h3>}
                <ul className="flex flex-col gap-3">
                  {rows.map((exhibit) => (
                    <li key={exhibit.id}>
                      <CircleCard
                        eventId={event.id}
                        exhibit={exhibit}
                        // 見るだけの人は登録できないので、知らせない。
                        missing={canEdit(event.role) ? missingOf(exhibit) : []}
                      />
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
        </>
      )}
    </>
  );
}

function CircleCard({ eventId, exhibit, missing }: { eventId: string; exhibit: ListedExhibit; missing: string[] }) {
  const { circle, visitOrder, memo } = exhibit;
  return (
    <Link href={`/events/${eventId}/circles/${circle.id}`} className="block rounded-xl">
      <Card className="gap-1 px-4">
        <span className="flex items-baseline justify-between gap-4">
          <span className="min-w-0 text-lg font-bold break-words">
            <SpaceText {...exhibit} />
          </span>
          {visitOrder !== null && <span className="shrink-0 text-sm">巡回 {visitOrder}</span>}
        </span>
        <span className="flex items-center gap-2">
          {circle.iconImageId && (
            // 名前がすぐ横にあるので、読み上げでは飛ばす。
            <EventImage eventId={eventId} imageId={circle.iconImageId} size="thumb" alt="" className="size-10 rounded-full" />
          )}
          <span className="min-w-0 font-bold break-words">{circle.name}</span>
        </span>
        {circle.authors.length > 0 && (
          <span className="text-sm break-words">
            {circle.authors.map(({ name, xHandle }) => name || `@${xHandle}`).join("、")}
          </span>
        )}
        {memo && <span className="line-clamp-2 text-sm break-words">{memo}</span>}
        <MissingTags names={missing} />
      </Card>
    </Link>
  );
}
