"use client";

import { type FormEvent, useState } from "react";
import { BackLink } from "@/components/back-link";
import { SelectField, SubmitButton, TextField } from "@/components/form-parts";
import { FieldError } from "@/components/ui/field";
import { NativeSelectOption } from "@/components/ui/native-select";
import { useCurrentUser } from "@/features/auth/current-user";
import type { EventDetail } from "@/features/events/api";
import { DaySwitch } from "@/features/events/day-switch";
import { useEventParams } from "@/features/events/event-params";
import { formatDate, formatYen } from "@/features/events/format";
import { LoadStatus, StaleNotice } from "@/features/events/load-status";
import { useSelectedDay } from "@/features/events/selected-day";
import { ImageField, useImageField } from "@/features/images/image-field";
import { addImpulse } from "@/features/offline/impulses";
import { syncRecords } from "@/features/offline/sync";
import { SyncStatus } from "@/features/offline/sync-status";
import { useCircles } from "@/features/offline/use-records";
import { PLACE_MAX } from "@/server/item-rules";
import { canEdit } from "@/server/group-rules";
import { ImpulseList } from "./impulse-list";
import { readImpulseInput } from "./read-input";

export function TodayBackLink() {
  const { eventId } = useEventParams();
  return <BackLink href={`/events/${eventId}/today`}>当日リスト</BackLink>;
}

/** 突発購入の登録。圏外でも使うので、記録しても画面を移らず、下の一覧で確かめてもらう。 */
export function ImpulsePage() {
  const { eventId } = useEventParams();
  const { state, retry } = useCircles(eventId);
  if (state.status !== "ready") return <LoadStatus status={state.status} retry={retry} />;
  return (
    <>
      {state.stale && <StaleNotice retry={retry} />}
      <DaySwitch event={state.data.event} />
      {canEdit(state.data.event.role) ? (
        <ImpulseForm event={state.data.event} />
      ) : (
        <p>ほかの人のイベントなので、記録できません。</p>
      )}
      <ImpulseList {...state.data} />
    </>
  );
}

function ImpulseForm({ event }: { event: EventDetail }) {
  const day = useSelectedDay(event);
  const userId = useCurrentUser()?.id;
  const photo = useImageField(event.id, "impulse", null);
  const [recording, setRecording] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");

  const save = async (submit: FormEvent<HTMLFormElement>) => {
    submit.preventDefault();
    if (!userId || recording) return;
    const form = submit.currentTarget;
    const data = new FormData(form);
    setDone("");
    const input = readImpulseInput(data);
    if (typeof input === "string") {
      setError(input);
      return;
    }
    const dayId = day?.id ?? String(data.get("dayId") ?? "");
    if (!dayId) {
      setError("開催日を選んでください");
      return;
    }
    setError("");
    setRecording(true);
    try {
      await addImpulse({ userId, eventId: event.id }, { ...input, dayId }, await photo.read());
      void syncRecords();
      form.reset();
      photo.reset();
      setDone(`「${input.place}」${formatYen(input.amount)}を記録しました`);
    } catch {
      setError("この端末に記録できませんでした。空き容量を確かめてください");
    }
    setRecording(false);
  };

  return (
    <form method="post" onSubmit={save} className="flex flex-col gap-5">
      {!day && (
        <SelectField label="開催日" name="dayId" defaultValue="" required>
          <NativeSelectOption value="" disabled>
            選んでください
          </NativeSelectOption>
          {event.days.map(({ id, label, date }) => (
            <NativeSelectOption key={id} value={id}>
              {label} {formatDate(date)}
            </NativeSelectOption>
          ))}
        </SelectField>
      )}
      <TextField label="サークル名かスペース番号" name="place" maxLength={PLACE_MAX} autoComplete="off" required />
      <TextField label="払った金額(合計)" name="amount" inputMode="numeric" autoComplete="off" required />
      <ImageField label="写真" field={photo} eventId={event.id} />
      <FieldError>{error}</FieldError>
      <SubmitButton size="lg" disabled={recording}>
        記録する
      </SubmitButton>
      <p role="status" className="break-words empty:hidden">
        {done}
      </p>
      <SyncStatus />
    </form>
  );
}
