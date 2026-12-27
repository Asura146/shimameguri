"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { type EventDetail, loadEvent } from "./api";
import { DaySwitch } from "./day-switch";
import { formatDates, formatYen } from "./format";
import { LoadStatus, StaleNotice } from "./load-status";
import { useSelectedDay } from "./selected-day";
import { useLoad } from "./use-load";

export function EventHome() {
  const { eventId } = useParams<{ eventId: string }>();
  const { state, retry } = useLoad(loadEvent, eventId);
  if (state.status !== "ready") return <LoadStatus status={state.status} retry={retry} />;
  return (
    <>
      {state.stale && <StaleNotice retry={retry} />}
      <Detail event={state.data} />
    </>
  );
}

function Detail({ event }: { event: EventDetail }) {
  const day = useSelectedDay(event);
  return (
    <>
      <div className="flex items-start justify-between gap-4">
        <h1 className="min-w-0 text-2xl font-bold break-words">{event.name}</h1>
        <Link href={`/events/${event.id}/edit`} className="-my-1.5 flex min-h-11 shrink-0 items-center font-bold text-accent">
          編集
        </Link>
      </div>
      <DaySwitch event={event} />
      <Link href={`/events/${event.id}/circles`} className="flex min-h-14 items-center justify-between rounded-xl bg-white px-4 text-lg font-bold shadow-sm">
        サークル
        <span aria-hidden>›</span>
      </Link>
      <dl className="flex flex-col gap-4 rounded-xl bg-white p-4 shadow-sm">
        {/* 1日だけのイベントでは切り替えが無いので、両方の予算を出す。 */}
        {(!day || event.days.length === 1) && <Item title="イベント全体の予算" value={formatYen(event.budget)} large />}
        {day && <Item title={`${day.label}の予算`} value={formatYen(day.budget)} large />}
      </dl>
      <dl className="flex flex-col gap-4">
        <Item title="開催日" value={formatDates(event.days.map(({ date }) => date))} />
        {event.venue && <Item title="会場" value={event.venue} />}
        <Item title="テンプレート" value={event.template.name} />
        {event.memo && <Item title="メモ" value={event.memo} />}
      </dl>
    </>
  );
}

function Item({ title, value, large = false }: { title: string; value: string; large?: boolean }) {
  return (
    <div>
      <dt className="text-sm">{title}</dt>
      <dd className={`break-words whitespace-pre-wrap ${large ? "text-2xl font-bold" : "font-bold"}`}>{value}</dd>
    </div>
  );
}
