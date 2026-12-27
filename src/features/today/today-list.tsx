"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { Card } from "@/components/ui/card";
import { loadCircle, loadCircles } from "@/features/circles/api";
import { SpaceText } from "@/features/circles/space-text";
import { DaySwitch } from "@/features/events/day-switch";
import { LoadStatus, StaleNotice } from "@/features/events/load-status";
import { useSelectedDay } from "@/features/events/selected-day";
import { discardLoaded, useLoad } from "@/features/events/use-load";
import { groupToBuy } from "./to-buy";
import { TodayRow } from "./today-row";

type Loaded = NonNullable<Awaited<ReturnType<typeof loadCircles>>>;

export function TodayListPage() {
  const { eventId } = useParams<{ eventId: string }>();
  const { state, retry } = useLoad(loadCircles, eventId);
  if (state.status !== "ready") return <LoadStatus status={state.status} retry={retry} />;
  return (
    <>
      {state.stale && <StaleNotice retry={retry} />}
      <DaySwitch event={state.data.event} />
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
  const { kept, keep } = useKept();
  const days = day ? [day] : event.days;
  const inDays = exhibits.filter(({ dayId }) => days.some(({ id }) => id === dayId));
  const groups = groupToBuy(inDays, purchases, kept);
  const left = groups.flatMap(({ rows }) => rows).filter(({ status }) => status === "planned").length;

  return (
    <>
      <p role="status" className="font-bold">
        {left > 0 ? `未購入 ${left}件` : "未購入の頒布物はありません"}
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
                      <span className="text-2xl font-bold break-words">
                        <SpaceText {...exhibit} />
                      </span>
                      <span className="font-bold break-words">{exhibit.circle.name}</span>
                      {exhibit.memo && <span className="text-sm break-words whitespace-pre-wrap">{exhibit.memo}</span>}
                    </Link>
                    <ul>
                      {rows.map((purchase) => (
                        <li key={purchase.id} className="border-t py-3">
                          <TodayRow
                            eventId={event.id}
                            purchase={purchase}
                            onRecord={() => keep(purchase.id)}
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
