"use client";

import Link from "next/link";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { readSavedEvents } from "@/features/offline/saved-events";
import { type EventSummary, loadEvents } from "./api";
import { formatDates } from "./format";
import { groupEvents } from "./group-events";
import { LoadStatus, StaleNotice } from "./load-status";
import { useLoad } from "./use-load";

export function EventList() {
  const { state, retry } = useLoad(loadEvents, undefined, readSavedEvents);
  if (state.status !== "ready") return <LoadStatus status={state.status} retry={retry} />;

  const { upcoming, past } = groupEvents(state.data.events, state.data.today);
  return (
    <>
      {state.stale && <StaleNotice retry={retry} />}
      {state.data.events.length === 0 && <p>まだイベントがありません。最初のイベントを作りましょう。</p>}
      <Section title="これからのイベント" events={upcoming} />
      <Section title="終わったイベント" events={past} />
    </>
  );
}

function Section({ title, events }: { title: string; events: EventSummary[] }) {
  if (events.length === 0) return null;
  return (
    <section className="flex flex-col gap-3">
      <h2 className="font-bold">{title}</h2>
      <ul className="flex flex-col gap-3">
        {events.map((event) => (
          <li key={event.id}>
            <Link href={`/events/${event.id}`} className="block rounded-xl">
              <Card className="gap-1">
                <CardHeader>
                  <CardTitle className="min-w-0 break-words">{event.name}</CardTitle>
                </CardHeader>
                <CardContent className="flex flex-col gap-1">
                  <span>{formatDates(event.dates)}</span>
                  {event.venue && <span className="break-words">{event.venue}</span>}
                </CardContent>
              </Card>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
