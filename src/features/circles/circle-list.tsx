"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { inputClass, Labeled } from "@/components/form-parts";
import type { EventDetail } from "@/features/events/api";
import { DaySwitch } from "@/features/events/day-switch";
import { LoadStatus, StaleNotice } from "@/features/events/load-status";
import { useSelectedDay } from "@/features/events/selected-day";
import { useLoad } from "@/features/events/use-load";
import { type ListedExhibit, loadCircles } from "./api";
import { arrange, hallsOf, type SortKey } from "./arrange";
import { SpaceText } from "./space-text";

type Filter = { search: string; sort: SortKey; hall: string };

export function CircleList() {
  const { eventId } = useParams<{ eventId: string }>();
  const { state, retry } = useLoad(loadCircles, eventId);
  // 保存のあとの読み直しで Content は作り直されるので、選んだ条件はここに持つ。
  const [filter, setFilter] = useState<Filter>({ search: "", sort: "space", hall: "" });
  if (state.status !== "ready") return <LoadStatus status={state.status} retry={retry} />;
  return (
    <>
      {state.stale && <StaleNotice retry={retry} />}
      <Content {...state.data} filter={filter} changeFilter={(change) => setFilter({ ...filter, ...change })} />
    </>
  );
}

function Content({
  event,
  exhibits,
  filter,
  changeFilter,
}: {
  event: EventDetail;
  exhibits: ListedExhibit[];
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
  const shown = arrange(inDays, { dayIds, hall, search, sort });

  return (
    <>
      <DaySwitch event={event} />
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
                {days.length > 1 && <h2 className="font-bold">{label}</h2>}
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
