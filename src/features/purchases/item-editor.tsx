"use client";

import { useParams, useRouter, useSearchParams } from "next/navigation";
import { circleKey, loadCircle } from "@/features/circles/api";
import { LoadStatus } from "@/features/events/load-status";
import { useLoad } from "@/features/events/use-load";
import { ItemForm } from "./item-form";

// key に bfcacheId を使う理由は、イベントの編集画面(event-editor.tsx)と同じ。

export function NewItem() {
  return <NewItemForm key={useRouter().bfcacheId} />;
}

function NewItemForm() {
  const { eventId, circleId } = useParams<{ eventId: string; circleId: string }>();
  const wanted = useSearchParams().get("exhibit");
  const { state, retry } = useLoad(loadCircle, circleKey(eventId, circleId));
  if (state.status !== "ready") {
    return <LoadStatus status={state.status} retry={retry} target="サークル" listHref={`/events/${eventId}`} />;
  }
  const { event, circle } = state.data;
  const exhibit = circle.exhibits.find(({ id }) => id === wanted) ?? circle.exhibits[0];
  return <ItemForm event={event} circle={circle} exhibitId={exhibit.id} />;
}

export function EditItem() {
  return <EditItemForm key={useRouter().bfcacheId} />;
}

function EditItemForm() {
  const { eventId, circleId, itemId } = useParams<{ eventId: string; circleId: string; itemId: string }>();
  const { state, retry } = useLoad(loadCircle, circleKey(eventId, circleId));
  const purchase = state.status === "ready" ? state.data.purchases.find(({ item }) => item.id === itemId) : undefined;
  if (state.status !== "ready" || !purchase) {
    return (
      <LoadStatus
        status={state.status === "ready" ? "missing" : state.status}
        retry={retry}
        target="頒布物"
        listHref={`/events/${eventId}/circles/${circleId}`}
      />
    );
  }
  const { event, circle } = state.data;
  return <ItemForm event={event} circle={circle} purchase={purchase} exhibitId={purchase.item.exhibitId} />;
}
