"use client";

import { ChevronDownIcon } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { CircleList, type Filter, NO_FILTER } from "@/features/circles/circle-list";
import { countWaiting } from "@/features/errands/in-day";
import { DownloadCard } from "@/features/offline/download-card";
import { useCircles } from "@/features/offline/use-records";
import { Totals } from "@/features/purchases/totals";
import { cn } from "@/lib/utils";
import { canEdit } from "@/server/group-rules";
import type { EventDetail } from "./api";
import { DaySwitch } from "./day-switch";
import { useEventParams } from "./event-params";
import { formatDates, formatYen } from "./format";
import { LoadStatus, StaleNotice } from "./load-status";
import { useSelectedDay } from "./selected-day";

export function EventHome() {
  const { eventId } = useEventParams();
  const { state, retry } = useCircles(eventId);
  // 保存のあとの読み直しで一覧は作り直されるので、絞り込みはここに持つ。
  const [filter, setFilter] = useState<Filter>(NO_FILTER);
  if (state.status !== "ready") return <LoadStatus status={state.status} retry={retry} />;
  const { event, exhibits, purchases, impulses, errands, maps } = state.data;
  const editable = canEdit(event.role);
  const waiting = countWaiting(errands);
  // グループを使っていない人には、お使いへの入口を出さない。
  const hasErrands = editable && (event.inGroup || errands.length > 0 || purchases.some(({ errand }) => errand));
  return (
    <>
      {state.stale && <StaleNotice retry={retry} />}
      <div className="flex items-start justify-between gap-4">
        <h1 className="min-w-0 text-2xl font-bold break-words">{event.name}</h1>
        {editable && (
          <Link href={`/events/${event.id}/edit`} className={cn(buttonVariants({ variant: "link", size: "inline" }), "-my-1.5")}>
            編集
          </Link>
        )}
      </div>
      {event.shared && (
        <div>
          <p className="text-sm break-words">{event.shared.owner}さんのイベントです。見ることだけができます。</p>
          {event.shared.groups.map(({ id, name }) => (
            <Link key={id} href={`/groups/${id}`} className={cn(buttonVariants({ variant: "link", size: "inline" }), "max-w-full")}>
              <span className="truncate">グループ「{name}」へ</span>
            </Link>
          ))}
        </div>
      )}
      <DaySwitch event={event} />
      <Totals event={event} exhibits={exhibits} purchases={purchases} impulses={impulses} errands={errands} />
      <div className="grid grid-cols-2 gap-3">
        {editable && (
          <Link href={`/events/${event.id}/today`} className={cn(buttonVariants({ variant: "outline" }))}>
            当日リスト
          </Link>
        )}
        <Link href={`/events/${event.id}/purchases`} className={cn(buttonVariants({ variant: "outline" }))}>
          購入リスト
        </Link>
        <Link href={`/events/${event.id}/map`} className={cn(buttonVariants({ variant: "outline" }), editable && !hasErrands && "col-span-2")}>
          マップ
        </Link>
        {hasErrands && (
          <Link href={`/events/${event.id}/errands`} className={cn(buttonVariants({ variant: waiting > 0 ? "default" : "outline" }))}>
            お使い{waiting > 0 && `(返事待ち ${waiting})`}
          </Link>
        )}
      </div>
      {editable && <DownloadCard eventId={event.id} />}
      <EventInfo event={event} />
      <h2 className="text-xl font-bold">サークル</h2>
      <CircleList
        event={event}
        exhibits={exhibits}
        purchases={purchases}
        maps={maps}
        filter={filter}
        changeFilter={(change) => setFilter({ ...filter, ...change })}
      />
    </>
  );
}

/** 予算や会場。サークルの一覧がすぐ見えるよう、ふだんは閉じておく。 */
function EventInfo({ event }: { event: EventDetail }) {
  const day = useSelectedDay(event);
  const isMine = canEdit(event.role);
  return (
    <Card className="gap-0 py-0">
      <Collapsible>
        <CollapsibleTrigger className="group flex min-h-12 w-full items-center justify-between rounded-xl px-4 font-bold outline-none focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset">
          {isMine ? "予算・会場など" : "開催日・会場など"}
          <ChevronDownIcon
            aria-hidden
            className="size-5 text-muted-foreground transition-transform group-data-panel-open:rotate-180"
          />
        </CollapsibleTrigger>
        <CollapsibleContent render={<dl />} className="flex flex-col gap-4 px-4 pt-1 pb-4">
          {/* 1日だけのイベントでは切り替えが無いので、両方の予算を出す。 */}
          {isMine && (!day || event.days.length === 1) && <Item title="イベント全体の予算" value={formatYen(event.budget)} />}
          {isMine && day && <Item title={`${day.label}の予算`} value={formatYen(day.budget)} />}
          <Item title="開催日" value={formatDates(event.days.map(({ date }) => date))} />
          {event.venue && <Item title="会場" value={event.venue} />}
          <Item title="テンプレート" value={event.template.name} />
          {event.memo && <Item title="メモ" value={event.memo} />}
        </CollapsibleContent>
      </Collapsible>
    </Card>
  );
}

function Item({ title, value }: { title: string; value: string }) {
  return (
    <div>
      <dt className="text-sm">{title}</dt>
      <dd className="font-bold break-words whitespace-pre-wrap">{value}</dd>
    </div>
  );
}
