"use client";

import { useParams, useRouter } from "next/navigation";
import { BackLink } from "@/components/back-link";
import { loadEvent } from "@/features/events/api";
import { LoadStatus } from "@/features/events/load-status";
import { useLoad } from "@/features/events/use-load";
import { circleKey, loadCircle } from "./api";
import { CircleForm } from "./circle-form";

export function EventBackLink() {
  const { eventId } = useParams<{ eventId: string }>();
  return <BackLink href={`/events/${eventId}`}>イベント</BackLink>;
}

export function ListBackLink() {
  const { eventId } = useParams<{ eventId: string }>();
  return <BackLink href={`/events/${eventId}/circles`}>サークル一覧</BackLink>;
}

export function CircleBackLink() {
  const { eventId, circleId } = useParams<{ eventId: string; circleId: string }>();
  return <BackLink href={`/events/${eventId}/circles/${circleId}`}>サークル</BackLink>;
}

// key に bfcacheId を使う理由は、イベントの編集画面(event-editor.tsx)と同じ。

export function NewCircle() {
  const { eventId } = useParams<{ eventId: string }>();
  return <NewCircleForm key={useRouter().bfcacheId} eventId={eventId} />;
}

function NewCircleForm({ eventId }: { eventId: string }) {
  const { state, retry } = useLoad(loadEvent, eventId);
  if (state.status !== "ready") return <LoadStatus status={state.status} retry={retry} />;
  return <CircleForm event={state.data} />;
}

export function EditCircle() {
  const { eventId, circleId } = useParams<{ eventId: string; circleId: string }>();
  return <EditCircleForm key={useRouter().bfcacheId} eventId={eventId} circleId={circleId} />;
}

function EditCircleForm({ eventId, circleId }: { eventId: string; circleId: string }) {
  const { state, retry } = useLoad(loadCircle, circleKey(eventId, circleId));
  if (state.status !== "ready") {
    return <LoadStatus status={state.status} retry={retry} target="サークル" listHref={`/events/${eventId}/circles`} />;
  }
  return <CircleForm event={state.data.event} circle={state.data.circle} />;
}
