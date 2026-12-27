"use client";

import { useParams, useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import { BackLink } from "@/components/back-link";
import { DeleteButton } from "@/components/delete-button";
import { SelectField, SubmitButton, TextField } from "@/components/form-parts";
import { FieldError } from "@/components/ui/field";
import { NativeSelectOption } from "@/components/ui/native-select";
import { useSending } from "@/components/use-sending";
import { type LoadedEvent, loadCircle, loadCircles } from "@/features/circles/api";
import { formatDate } from "@/features/events/format";
import { LoadStatus } from "@/features/events/load-status";
import { discardLoaded, useLoad } from "@/features/events/use-load";
import { ImageField, useImageField } from "@/features/images/image-field";
import { forgetPhoto } from "@/features/offline/impulses";
import { formatSpace } from "@/lib/parser/space";
import { PLACE_MAX } from "@/server/item-rules";
import { deleteImpulse, type Impulse, updateImpulse } from "./api";
import { readImpulseInput } from "./read-input";

type Params = { eventId: string; impulseId: string };

export function ImpulseBackLink() {
  const { eventId } = useParams<Params>();
  return <BackLink href={`/events/${eventId}/impulse`}>突発購入</BackLink>;
}

// key に bfcacheId を使う理由は、イベントの編集画面(event-editor.tsx)と同じ。

export function EditImpulse() {
  return <EditImpulseForm key={useRouter().bfcacheId} />;
}

function EditImpulseForm() {
  const { eventId, impulseId } = useParams<Params>();
  const { state, retry } = useLoad(loadCircles, eventId);
  const impulse = state.status === "ready" ? state.data.impulses.find(({ id }) => id === impulseId) : undefined;
  if (state.status !== "ready" || !impulse) {
    return (
      <LoadStatus
        status={state.status === "ready" ? "missing" : state.status}
        retry={retry}
        target="突発購入"
        listHref={`/events/${eventId}/impulse`}
      />
    );
  }
  return <ImpulseEditForm {...state.data} impulse={impulse} />;
}

function ImpulseEditForm({ impulse: loaded, ...data }: LoadedEvent & { impulse: Impulse }) {
  // 開いたときのまま持つ。理由はイベントの編集(event-form.tsx)と同じ。
  const [{ event, exhibits, purchases, impulse }] = useState({ ...data, impulse: loaded });
  const [exhibitId, setExhibitId] = useState(impulse.exhibitId ?? "");
  const photo = useImageField(event.id, "impulse", impulse.imageId);
  const [error, setError] = useState("");
  const { sending, setSending, leave } = useSending();
  const listHref = `/events/${event.id}/impulse`;
  const items = purchases.filter(({ item }) => item.exhibitId === exhibitId).map(({ item }) => item);

  const save = async (submit: FormEvent<HTMLFormElement>) => {
    submit.preventDefault();
    const form = new FormData(submit.currentTarget);
    const input = readImpulseInput(form);
    if (typeof input === "string") {
      setError(input);
      return;
    }
    setError("");
    setSending(true);
    // 画像を先に送る理由は、サークルの編集(circle-form.tsx)と同じ。
    if (photo.changed) await forgetPhoto(impulse.id).catch(() => {});
    const photoError = await photo.apply(impulse.id);
    if (photoError) {
      setSending(false);
      setError(photoError);
      return;
    }
    const result = await updateImpulse(event.id, impulse.id, {
      ...input,
      version: impulse.version,
      // サークルに紐づけたら、開催日はその配置の日になる。
      dayId: form.has("dayId") ? String(form.get("dayId")) || null : impulse.dayId,
      exhibitId: exhibitId || null,
      itemId: String(form.get("itemId") ?? "") || null,
    });
    if ("error" in result) {
      setSending(false);
      setError(result.error);
      return;
    }
    discardLoaded(loadCircles, loadCircle);
    leave(listHref);
  };

  const remove = async () => {
    setError("");
    setSending(true);
    const failure = await deleteImpulse(event.id, impulse.id);
    if (failure) {
      setSending(false);
      setError(failure);
      return;
    }
    discardLoaded(loadCircles, loadCircle);
    leave(listHref);
  };

  return (
    <form method="post" onSubmit={save} className="flex flex-col gap-5">
      <TextField
        label="サークル名かスペース番号"
        name="place"
        defaultValue={impulse.place}
        maxLength={PLACE_MAX}
        autoComplete="off"
        required
      />
      <TextField
        label="払った金額(合計)"
        name="amount"
        defaultValue={impulse.amount}
        inputMode="numeric"
        autoComplete="off"
        required
      />
      <SelectField
        label="登録済みのサークル"
        value={exhibitId}
        onChange={(change) => setExhibitId(change.target.value)}
        hint="一覧に無ければ、先にサークルを登録してください"
      >
        <NativeSelectOption value="">紐づけない</NativeSelectOption>
        {exhibits.map(({ id, dayId, space, spaceRaw, circle }) => {
          const day = event.days.length > 1 ? event.days.find((candidate) => candidate.id === dayId) : undefined;
          const place = space ? formatSpace(space) : spaceRaw;
          return (
            <NativeSelectOption key={id} value={id}>
              {[day?.label, place, circle.name].filter(Boolean).join(" ")}
            </NativeSelectOption>
          );
        })}
      </SelectField>
      {items.length > 0 && (
        // サークルを選び直したら、頒布物も選び直してもらう。
        <SelectField
          key={exhibitId}
          label="頒布物"
          name="itemId"
          defaultValue={items.some(({ id }) => id === impulse.itemId) ? (impulse.itemId ?? "") : ""}
          hint="選んでも、その頒布物の購入状況は変わりません"
        >
          <NativeSelectOption value="">紐づけない</NativeSelectOption>
          {items.map(({ id, title }) => (
            <NativeSelectOption key={id} value={id}>
              {title}
            </NativeSelectOption>
          ))}
        </SelectField>
      )}
      {!exhibitId && event.days.length > 1 && (
        <SelectField label="開催日" name="dayId" defaultValue={impulse.dayId ?? ""}>
          {impulse.dayId === null && <NativeSelectOption value="">開催日なし</NativeSelectOption>}
          {event.days.map(({ id, label, date }) => (
            <NativeSelectOption key={id} value={id}>
              {label} {formatDate(date)}
            </NativeSelectOption>
          ))}
        </SelectField>
      )}
      <ImageField label="写真" field={photo} eventId={event.id} />
      <FieldError>{error}</FieldError>
      <SubmitButton disabled={sending}>保存する</SubmitButton>
      <DeleteButton
        title={`突発購入「${impulse.place}」を削除しますか?`}
        description="払った金額の記録と写真も消えます。元に戻せません。"
        disabled={sending}
        onDelete={remove}
      >
        この突発購入を削除
      </DeleteButton>
    </form>
  );
}
