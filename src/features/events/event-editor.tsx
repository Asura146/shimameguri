"use client";

import { useParams, useRouter } from "next/navigation";
import { BackLink } from "@/components/back-link";
import { loadEventForEdit, loadTemplates } from "./api";
import { EventForm } from "./event-form";
import { LoadStatus } from "./load-status";
import { useLoad } from "./use-load";

// 画面を離れても入力が残るので、リンクから開いたときは bfcacheId で作り直す。「戻る」では残す。

export function NewEvent() {
  return <NewEventForm key={useRouter().bfcacheId} />;
}

function NewEventForm() {
  const { state, retry } = useLoad(loadTemplates, undefined);
  if (state.status !== "ready") return <LoadStatus status={state.status} retry={retry} />;
  return <EventForm templates={state.data} />;
}

export function EditEvent() {
  const { eventId } = useParams<{ eventId: string }>();
  return <EditEventForm key={useRouter().bfcacheId} eventId={eventId} />;
}

export function EditBackLink() {
  const { eventId } = useParams<{ eventId: string }>();
  return <BackLink href={`/events/${eventId}`}>イベント</BackLink>;
}

function EditEventForm({ eventId }: { eventId: string }) {
  const { state, retry } = useLoad(loadEventForEdit, eventId);
  if (state.status !== "ready") return <LoadStatus status={state.status} retry={retry} />;
  return <EventForm templates={state.data.templates} event={state.data.event} />;
}
