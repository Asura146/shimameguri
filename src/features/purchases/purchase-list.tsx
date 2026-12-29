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
import { ErrandPlace, TermsText } from "@/features/errands/errand-info";
import { errandsInDay, groupReceived, isAccepted } from "@/features/errands/in-day";
import { ImpulseList } from "@/features/impulse/impulse-list";
import { SyncStatus } from "@/features/offline/sync-status";
import { useCircles } from "@/features/offline/use-records";
import { canEdit } from "@/server/group-rules";
import { PURCHASE_STATUSES } from "@/server/item-rules";
import type { Purchase } from "./api";
import { AmountText } from "./amount-text";
import { STATUS_LABELS } from "./labels";
import { PurchaseRow } from "./purchase-row";
import { isMine, priorityRanks } from "./summary";
import { RecordFields } from "./record-fields";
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

function List({ event, exhibits, purchases, impulses, errands }: LoadedEvent) {
  const day = useSelectedDay(event);
  const [sort, setSort] = useState<SortKey>("space");
  const [status, setStatus] = useState<Purchase["status"] | "">("");
  const days = day ? [day] : event.days;
  const dayIds = days.map(({ id }) => id);
  const shown = status ? purchases.filter((purchase) => purchase.status === status) : purchases;
  const groups = arrange(exhibits, { dayIds, hall: "", search: "", sort, ranks: priorityRanks(purchases.filter(isMine)) })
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
                          <PurchaseRow event={event} circleId={exhibit.circle.id} purchase={purchase} />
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
      <ErrandList
        event={event}
        errands={errandsInDay(errands.filter(isAccepted), event.days, day).filter((errand) => !status || errand.status === status)}
      />
      {(status === "" || status === "bought") && (
        <ImpulseList event={event} exhibits={exhibits} purchases={purchases} impulses={impulses} />
      )}
    </>
  );
}

/** 承諾したお使い。自分の買い物とは分けて出す。 */
function ErrandList({ event, errands }: Pick<LoadedEvent, "event" | "errands">) {
  if (errands.length === 0) return null;
  return (
    <section className="flex flex-col gap-3">
      <h2 className="font-bold">頼まれたお使い(立替)</h2>
      <ul className="flex flex-col gap-3">
        {groupReceived(errands).map((group) => (
          <li key={group[0].item.exhibitId}>
            <Card className="gap-0 px-4 pb-1">
              <ErrandPlace errand={group[0]} />
              <ul>
                {group.map((errand) => (
                  <li key={errand.id} className="flex flex-col gap-2 border-t py-3">
                    <div>
                      <p className="font-bold break-words">{errand.item.title}</p>
                      <p className="text-sm">
                        <AmountText purchase={errand} />
                      </p>
                      <TermsText {...errand} />
                    </div>
                    <RecordFields eventId={event.id} purchase={errand} isErrand />
                  </li>
                ))}
              </ul>
            </Card>
          </li>
        ))}
      </ul>
    </section>
  );
}
