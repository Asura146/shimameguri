"use client";

import Link from "next/link";
import { useState } from "react";
import { SelectField } from "@/components/form-parts";
import { Card } from "@/components/ui/card";
import { NativeSelectOption } from "@/components/ui/native-select";
import type { LoadedEvent } from "@/features/circles/api";
import { arrange, type SortKey } from "@/features/circles/arrange";
import { SpaceText } from "@/features/circles/space-text";
import { DaySwitch } from "@/features/events/day-switch";
import { useEventParams } from "@/features/events/event-params";
import { LoadStatus, StaleNotice } from "@/features/events/load-status";
import { useSelectedDay } from "@/features/events/selected-day";
import { ImpulseList } from "@/features/impulse/impulse-list";
import { SyncStatus } from "@/features/offline/sync-status";
import { useCircles } from "@/features/offline/use-records";
import { canEdit } from "@/server/group-rules";
import { PURCHASE_STATUSES } from "@/server/item-rules";
import type { Purchase } from "./api";
import { STATUS_LABELS } from "./labels";
import { PurchaseRow } from "./purchase-row";
import { priorityRanks } from "./summary";
import { Totals } from "./totals";

export function PurchaseListPage() {
  const { eventId } = useEventParams();
  const { state, retry } = useCircles(eventId);
  if (state.status !== "ready") return <LoadStatus status={state.status} retry={retry} />;
  return (
    <>
      {state.stale && <StaleNotice retry={retry} />}
      <DaySwitch event={state.data.event} />
      <Totals {...state.data} />
      <List {...state.data} />
    </>
  );
}

function List({ event, exhibits, purchases, impulses }: LoadedEvent) {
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
          {canEdit(event.role) && <NativeSelectOption value="visit">巡回順</NativeSelectOption>}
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
      <SyncStatus>
        <p role="status">
          {count > 0
            ? `${count}件`
            : status
              ? "条件に合う頒布物がありません"
              : "まだ頒布物がありません。サークルの画面から追加できます。"}
        </p>
      </SyncStatus>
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
                          <PurchaseRow eventId={event.id} circleId={exhibit.circle.id} purchase={purchase} editable={canEdit(event.role)} />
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
      {(status === "" || status === "bought") && (
        <ImpulseList event={event} exhibits={exhibits} purchases={purchases} impulses={impulses} />
      )}
    </>
  );
}
