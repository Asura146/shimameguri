"use client";

import Link from "next/link";
import { inputClass, Labeled } from "@/components/form-parts";
import type { EventDetail } from "@/features/events/api";
import { useSelectedDay } from "@/features/events/selected-day";
import type { Purchase } from "@/features/purchases/api";
import { priorityRanks } from "@/features/purchases/summary";
import type { ListedExhibit } from "./api";
import { arrange, hallsOf, type SortKey } from "./arrange";
import { SpaceText } from "./space-text";

export type Filter = { search: string; sort: SortKey; hall: string };
export const NO_FILTER: Filter = { search: "", sort: "space", hall: "" };

/** イベントの画面に置く、選んだ開催日のサークル。 */
export function CircleList({
  event,
  exhibits,
  purchases,
  filter,
  changeFilter,
}: {
  event: EventDetail;
  exhibits: ListedExhibit[];
  purchases: Purchase[];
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
  const shown = arrange(inDays, { dayIds, hall, search, sort, ranks: priorityRanks(purchases) });

  return (
    <>
      <Link
        href={`/events/${event.id}/circles/new`}
        className="flex min-h-12 items-center justify-center rounded-xl bg-accent font-bold text-white"
      >
        サークルを登録する
      </Link>
      {inDays.length === 0 ? (
        <p>{day && event.days.length > 1 ? `${day.label}のサークルは、まだありません。` : "まだサークルがありません。"}</p>
      ) : (
        <>
          <input
            type="search"
            aria-label="サークルを探す"
            placeholder="名前・著者名・X ID・スペースで探す"
            value={search}
            onChange={(change) => changeFilter({ search: change.target.value })}
            className={inputClass}
          />
          <div className="grid grid-cols-2 gap-3">
            <Labeled label="並び順">
              <select value={sort} onChange={(change) => changeFilter({ sort: change.target.value as SortKey })} className={inputClass}>
                <option value="space">スペース順</option>
                <option value="visit">巡回順</option>
                <option value="priority">優先度順</option>
              </select>
            </Labeled>
            {halls.length > 0 && (
              <Labeled label="ホール">
                <select value={hall} onChange={(change) => changeFilter({ hall: change.target.value })} className={inputClass}>
                  <option value="">すべて</option>
                  {halls.map((name) => (
                    <option key={name}>{name}</option>
                  ))}
                </select>
              </Labeled>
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
                      <Card eventId={event.id} exhibit={exhibit} />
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

function Card({ eventId, exhibit }: { eventId: string; exhibit: ListedExhibit }) {
  const { circle, visitOrder, memo } = exhibit;
  return (
    <Link href={`/events/${eventId}/circles/${circle.id}`} className="flex flex-col gap-1 rounded-xl bg-white p-4 shadow-sm">
      <span className="flex items-baseline justify-between gap-4">
        <span className="min-w-0 text-lg font-bold break-words">
          <SpaceText {...exhibit} />
        </span>
        {visitOrder !== null && <span className="shrink-0 text-sm">巡回 {visitOrder}</span>}
      </span>
      <span className="font-bold break-words">{circle.name}</span>
      {circle.authors.length > 0 && (
        <span className="text-sm break-words">
          {circle.authors.map(({ name, xHandle }) => name || `@${xHandle}`).join("、")}
        </span>
      )}
      {memo && <span className="line-clamp-2 text-sm break-words">{memo}</span>}
    </Link>
  );
}
