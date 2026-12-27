"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import type { EventDetail } from "@/features/events/api";
import { formatDate } from "@/features/events/format";
import { LoadStatus, StaleNotice } from "@/features/events/load-status";
import { useLoad } from "@/features/events/use-load";
import { type CircleDetail, circleKey, loadCircle } from "./api";
import { SpaceText } from "./space-text";

export function CirclePage() {
  const { eventId, circleId } = useParams<{ eventId: string; circleId: string }>();
  const { state, retry } = useLoad(loadCircle, circleKey(eventId, circleId));
  if (state.status !== "ready") {
    return <LoadStatus status={state.status} retry={retry} target="サークル" listHref={`/events/${eventId}/circles`} />;
  }
  return (
    <>
      {state.stale && <StaleNotice retry={retry} />}
      <Detail {...state.data} />
    </>
  );
}

function Detail({ event, circle }: { event: EventDetail; circle: CircleDetail }) {
  return (
    <>
      <div className="flex items-start justify-between gap-4">
        <h1 className="min-w-0 text-2xl font-bold break-words">{circle.name}</h1>
        <Link
          href={`/events/${event.id}/circles/${circle.id}/edit`}
          className="-my-1.5 flex min-h-11 shrink-0 items-center font-bold text-accent"
        >
          編集
        </Link>
      </div>
      {circle.authors.length > 0 && (
        <ul aria-label="著者">
          {circle.authors.map(({ name, xHandle }, index) => (
            <li key={index} className="flex min-h-11 flex-wrap items-center gap-x-3">
              {name && <span className="min-w-0 break-words">{name}</span>}
              {xHandle && (
                <a
                  href={`https://x.com/${xHandle}`}
                  target="_blank"
                  rel="noreferrer"
                  className="flex min-h-11 items-center font-bold text-accent"
                >
                  X: @{xHandle}
                </a>
              )}
            </li>
          ))}
        </ul>
      )}
      <ul aria-label="配置" className="flex flex-col gap-3">
        {circle.exhibits.map((exhibit) => {
          const day = event.days.find(({ id }) => id === exhibit.dayId);
          return (
            <li key={exhibit.id} className="flex flex-col gap-1 rounded-xl bg-white p-4 shadow-sm">
              {day && (
                <span className="text-sm">
                  {event.days.length > 1 && `${day.label} `}
                  {formatDate(day.date)}
                </span>
              )}
              <span className="text-2xl font-bold break-words">
                <SpaceText {...exhibit} />
              </span>
              {exhibit.visitOrder !== null && <span>巡回順: {exhibit.visitOrder}</span>}
              {exhibit.memo && <p className="break-words whitespace-pre-wrap">{exhibit.memo}</p>}
            </li>
          );
        })}
      </ul>
    </>
  );
}
