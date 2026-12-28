"use client";

import { useParams, useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import { SubmitButton } from "@/components/form-parts";
import { FieldError } from "@/components/ui/field";
import { useSending } from "@/components/use-sending";
import { loadCircle, loadCircles } from "@/features/circles/api";
import type { EventDetail } from "@/features/events/api";
import { LoadStatus } from "@/features/events/load-status";
import { useShowDay } from "@/features/events/selected-day";
import { discardLoaded, useLoad } from "@/features/events/use-load";
import { updateMap, type VenueMap } from "./api";
import { DayField, NameField } from "./map-form";

// key に bfcacheId を使う理由は、イベントの編集画面(event-editor.tsx)と同じ。

export function EditMap() {
  return <EditMapForm key={useRouter().bfcacheId} />;
}

function EditMapForm() {
  const { eventId, mapId } = useParams<{ eventId: string; mapId: string }>();
  const { state, retry } = useLoad(loadCircles, eventId);
  const map = state.status === "ready" ? state.data.maps.find(({ id }) => id === mapId) : undefined;
  if (state.status !== "ready" || !map) {
    return (
      <LoadStatus
        status={state.status === "ready" ? "missing" : state.status}
        retry={retry}
        target="マップ"
        listHref={`/events/${eventId}/map`}
      />
    );
  }
  return <Form event={state.data.event} map={map} />;
}

/** 名前と開催日だけを変える。ページを替えるとピンの位置が合わなくなるので、PDF は登録し直してもらう。 */
function Form({ event: loadedEvent, map: loadedMap }: { event: EventDetail; map: VenueMap }) {
  // 開いたときのまま持つ。理由はイベントの編集(event-form.tsx)と同じ。
  const [{ event, map }] = useState({ event: loadedEvent, map: loadedMap });
  const showDay = useShowDay(event);
  const [error, setError] = useState("");
  const { sending, setSending, leave } = useSending();

  const save = async (submit: FormEvent<HTMLFormElement>) => {
    submit.preventDefault();
    if (sending) return;
    const form = new FormData(submit.currentTarget);
    const name = String(form.get("name") ?? "").trim();
    // 1日だけのイベントでは選ぶ欄が無いので、今のままにする。
    const dayId = form.has("dayId") ? String(form.get("dayId")) || null : map.dayId;
    if (!name) {
      setError("マップの名前を入力してください");
      return;
    }
    setError("");
    setSending(true);
    const result = await updateMap(event.id, map.id, { name, dayId });
    if ("error" in result) {
      setSending(false);
      setError(result.error);
      return;
    }
    discardLoaded(loadCircles, loadCircle);
    showDay(dayId);
    const [page] = map.pages;
    leave(`/events/${event.id}/map${page ? `?page=${page.imageId}` : ""}`);
  };

  return (
    <form method="post" onSubmit={save} className="flex flex-col gap-5">
      <NameField defaultValue={map.name} />
      <DayField
        event={event}
        defaultValue={map.dayId}
        hint="1日だけにすると、ほかの日のサークルのピンは出なくなります。全日共通に戻すと、また出ます"
      />
      <FieldError>{error}</FieldError>
      <SubmitButton disabled={sending}>保存する</SubmitButton>
    </form>
  );
}
