"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import type { LoadedEvent } from "@/features/circles/api";
import { SpaceText } from "@/features/circles/space-text";
import { ErrandPlace, TermsText } from "@/features/errands/errand-info";
import { errandsInDay } from "@/features/errands/in-day";
import { errandText } from "@/features/errands/request-link";
import { DaySwitch } from "@/features/events/day-switch";
import { useEventParams } from "@/features/events/event-params";
import { LoadStatus, StaleNotice } from "@/features/events/load-status";
import { formatDate } from "@/features/events/format";
import { useSelectedDay } from "@/features/events/selected-day";
import { ErrandPinLinks } from "@/features/maps/pin-links";
import { SyncStatus } from "@/features/offline/sync-status";
import { useCircles } from "@/features/offline/use-records";
import { isMine } from "@/features/purchases/summary";
import { cn } from "@/lib/utils";
import { canEdit } from "@/server/group-rules";
import { groupErrands, mixBySpace } from "./errand-cards";
import { groupToBuy } from "./to-buy";
import { TodayRow } from "./today-row";

export function TodayListPage() {
  const { eventId } = useEventParams();
  const { state, retry } = useCircles(eventId);
  if (state.status !== "ready") return <LoadStatus status={state.status} retry={retry} />;
  return (
    <>
      {state.stale && <StaleNotice retry={retry} />}
      <DaySwitch event={state.data.event} />
      <List {...state.data} />
    </>
  );
}

function List({ event, exhibits, purchases, errands, maps }: LoadedEvent) {
  const day = useSelectedDay(event);
  const { kept, keep } = useKept();
  const days = day ? [day] : event.days;
  const inDays = exhibits.filter(({ dayId }) => days.some(({ id }) => id === dayId));
  const groups = groupToBuy(inDays, purchases.filter(isMine), kept);
  const asked = groupErrands(errandsInDay(errands, event.days, day), kept);
  /** 自分のイベントに無い日のお使い。見落とさないよう、最後に出す。 */
  const otherDays = asked.filter(({ place }) => !event.days.some(({ date }) => date === place.date));
  const left = [...groups.flatMap(({ rows }) => rows), ...asked.flatMap((card) => card.errands)].filter(({ status }) => status === "planned").length;

  return (
    <>
      <SyncStatus>
        <p role="status" className="font-bold">
          {left > 0 ? `未購入 ${left}件` : "未購入の頒布物はありません"}
        </p>
      </SyncStatus>
      <div className="grid grid-cols-2 gap-3">
        {canEdit(event.role) && (
          <Link href={`/events/${event.id}/impulse`} className={cn(buttonVariants({ variant: "outline" }))}>
            突発購入を記録
          </Link>
        )}
        <Link href={`/events/${event.id}/map`} className={cn(buttonVariants({ variant: "outline" }))}>
          マップ
        </Link>
      </div>
      {days.map(({ id, label, date }) => {
        const inDay = mixBySpace(
          groups.filter(({ exhibit }) => exhibit.dayId === id),
          asked.filter(({ place }) => place.date === date),
          event.template.hallLabels,
        );
        if (inDay.length === 0) return null;
        return (
          <section key={id} className="flex flex-col gap-3">
            {days.length > 1 && <h2 className="font-bold">{label}</h2>}
            <ul className="flex flex-col gap-3">
              {inDay.map((card) =>
                "place" in card ? (
                  <li key={card.place.item.exhibitId}>
                    <ErrandCard event={event} maps={maps} {...card} keep={keep} />
                  </li>
                ) : (
                  <li key={card.exhibit.id}>
                    <OwnCard event={event} {...card} keep={keep} />
                  </li>
                ),
              )}
            </ul>
          </section>
        );
      })}
      {otherDays.length > 0 && (
        <section className="flex flex-col gap-3">
          <h2 className="font-bold">このイベントに無い日のお使い</h2>
          <ul className="flex flex-col gap-3">
            {otherDays.map((card) => (
              <li key={card.place.item.exhibitId}>
                <p>{formatDate(card.place.date)}</p>
                <ErrandCard event={event} maps={maps} {...card} keep={keep} />
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

function OwnCard({
  event,
  exhibit,
  rows,
  keep,
}: {
  event: LoadedEvent["event"];
  exhibit: LoadedEvent["exhibits"][number];
  rows: LoadedEvent["purchases"];
  keep: (id: string) => void;
}) {
  return (
    <Card className="gap-0 px-4 pt-2 pb-0">
      <Link href={`/events/${event.id}/circles/${exhibit.circle.id}`} className="flex min-h-11 flex-col justify-center pb-2">
        <span className="text-2xl font-bold break-words">
          <SpaceText {...exhibit} />
        </span>
        <span className="font-bold break-words">{exhibit.circle.name}</span>
        {exhibit.memo && <span className="text-sm break-words whitespace-pre-wrap">{exhibit.memo}</span>}
      </Link>
      <ul>
        {rows.map((purchase) => (
          <li key={purchase.id} className="border-t py-3">
            <TodayRow eventId={event.id} purchase={purchase} editable={canEdit(event.role)} onRecord={() => keep(purchase.id)}>
              {purchase.errand?.requestStatus === "pending" && <p className="text-sm">{errandText(purchase.errand)}</p>}
            </TodayRow>
          </li>
        ))}
      </ul>
    </Card>
  );
}

/** 頼まれたお使い。event と maps は自分のもの。 */
function ErrandCard({
  event,
  maps,
  place,
  errands,
  keep,
}: {
  event: LoadedEvent["event"];
  maps: LoadedEvent["maps"];
  place: LoadedEvent["errands"][number];
  errands: LoadedEvent["errands"];
  keep: (id: string) => void;
}) {
  return (
    <Card className="gap-0 border-primary px-4 pt-2 pb-0">
      <ErrandPlace errand={place} />
      <ErrandPinLinks event={event} errands={errands} maps={maps} />
      <ul>
        {errands.map((errand) => (
          <li key={errand.id} className="border-t py-3">
            <TodayRow eventId={event.id} purchase={errand} editable isErrand imageEventId={errand.eventId} onRecord={() => keep(errand.id)}>
              <TermsText {...errand} />
            </TodayRow>
          </li>
        ))}
      </ul>
    </Card>
  );
}

/** この画面で記録したばかりの購入。ほかの画面へ移るか、アプリが裏に回ったら片付ける。 */
function useKept() {
  const [kept, setKept] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => {
    const clear = () => setKept(new Set());
    const clearIfHidden = () => {
      if (document.visibilityState === "hidden") clear();
    };
    document.addEventListener("visibilitychange", clearIfHidden);
    return () => {
      document.removeEventListener("visibilitychange", clearIfHidden);
      clear();
    };
  }, []);
  return { kept, keep: (id: string) => setKept((ids) => new Set(ids).add(id)) };
}
