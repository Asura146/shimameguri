"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { SelectField } from "@/components/form-parts";
import { Card } from "@/components/ui/card";
import { NativeSelectOption } from "@/components/ui/native-select";
import { loadCircle, loadCircles } from "@/features/circles/api";
import { arrange, type SortKey } from "@/features/circles/arrange";
import { SpaceText } from "@/features/circles/space-text";
import { DaySwitch } from "@/features/events/day-switch";
import { LoadStatus, StaleNotice } from "@/features/events/load-status";
import { useSelectedDay } from "@/features/events/selected-day";
import { discardLoaded, useLoad } from "@/features/events/use-load";
import { PURCHASE_STATUSES } from "@/server/item-rules";
import type { Purchase } from "./api";
import { STATUS_LABELS } from "./labels";
import { PurchaseRow } from "./purchase-row";
import { priorityRanks } from "./summary";
import { Totals } from "./totals";

type Loaded = NonNullable<Awaited<ReturnType<typeof loadCircles>>>;

export function PurchaseListPage() {
  const { eventId } = useParams<{ eventId: string }>();
  const { state, retry } = useLoad(loadCircles, eventId);
  if (state.status !== "ready") return <LoadStatus status={state.status} retry={retry} />;
  return (
    <>
      {state.stale && <StaleNotice retry={retry} />}
      <DaySwitch event={state.data.event} />
      <Totals {...state.data} />
      <List
        {...state.data}
        onRecorded={() => {
          discardLoaded(loadCircle);
          retry();
        }}
      />
    </>
  );
}

function List({ event, exhibits, purchases, onRecorded }: Loaded & { onRecorded: () => void }) {
  const day = useSelectedDay(event);
  const [sort, setSort] = useState<SortKey>("space");
  const [status, setStatus] = useState<Purchase["status"] | "">("");
  const days = day ? [day] : event.days;
  const dayIds = days.map(({ id }) => id);
  const shown = status ? purchases.filter((purchase) => purchase.status === status) : purchases;
  const groups = arrange(exhibits, { dayIds, hall: "", search: "", sort, ranks: priorityRanks(purchases) })
    .map((exhibit) => ({ exhibit, rows: shown.filter(({ item }) => item.exhibitId === exhibit.id) }))
    .filter(({ rows }) => rows.length > 0);
  const count = groups.reduce((sum, { rows }) => sum + rows.length, 0);

  return (
    <>
      <div className="grid grid-cols-2 gap-3">
        <SelectField label="並び順" value={sort} onChange={(change) => setSort(change.target.value as SortKey)}>
          <NativeSelectOption value="space">スペース順</NativeSelectOption>
          <NativeSelectOption value="visit">巡回順</NativeSelectOption>
          <NativeSelectOption value="priority">優先度順</NativeSelectOption>
        </SelectField>
        <SelectField label="購入状況" value={status} onChange={(change) => setStatus(change.target.value as typeof status)}>
          <NativeSelectOption value="">すべて</NativeSelectOption>
          {PURCHASE_STATUSES.map((value) => (
            <NativeSelectOption key={value} value={value}>
              {STATUS_LABELS[value]}
            </NativeSelectOption>
          ))}
        </SelectField>
      </div>
      <p role="status">
        {count > 0
          ? `${count}件`
          : status
            ? "条件に合う頒布物がありません"
            : "まだ頒布物がありません。サークルの画面から追加できます。"}
      </p>
      {days.map(({ id, label }) => {
        const inDay = groups.filter(({ exhibit }) => exhibit.dayId === id);
        if (inDay.length === 0) return null;
        return (
          <section key={id} className="flex flex-col gap-3">
            {days.length > 1 && <h2 className="font-bold">{label}</h2>}
            <ul className="flex flex-col gap-3">
              {inDay.map(({ exhibit, rows }) => (
                <li key={exhibit.id}>
                  <Card className="gap-0 px-4 pt-2 pb-0">
                    <Link
                      href={`/events/${event.id}/circles/${exhibit.circle.id}`}
                      className="flex min-h-11 flex-col justify-center pb-2"
                    >
                      <span className="text-lg font-bold break-words">
                        <SpaceText {...exhibit} />
                      </span>
                      <span className="font-bold break-words">{exhibit.circle.name}</span>
                    </Link>
                    <ul>
                      {rows.map((purchase) => (
                        <li key={purchase.id} className="border-t py-3">
                          <PurchaseRow
                            eventId={event.id}
                            circleId={exhibit.circle.id}
                            purchase={purchase}
                            onRecorded={onRecorded}
                          />
                        </li>
                      ))}
                    </ul>
                  </Card>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </>
  );
}
