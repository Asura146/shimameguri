"use client";

import { useParams, useRouter } from "next/navigation";
import { type FormEvent, useId, useState } from "react";
import { BackLink } from "@/components/back-link";
import { SelectField, SubmitButton, TextField } from "@/components/form-parts";
import { FieldError } from "@/components/ui/field";
import { NativeSelectOption } from "@/components/ui/native-select";
import { useSending } from "@/components/use-sending";
import { loadCircle, loadCircles } from "@/features/circles/api";
import { type EventDetail, loadEvent } from "@/features/events/api";
import { formatDate } from "@/features/events/format";
import { LoadStatus } from "@/features/events/load-status";
import { useShowDay } from "@/features/events/selected-day";
import { discardLoaded, useLoad } from "@/features/events/use-load";
import { uploadImage } from "@/features/images/api";
import { PickButton } from "@/features/images/pick-button";
import { MAP_NAME_MAX, MAP_PAGES_MAX } from "@/server/map-rules";
import { createMap } from "./api";
import { pdfError, renderPage, withPdf } from "./pdf";

type Params = { eventId: string };

export function MapBackLink() {
  const { eventId } = useParams<Params>();
  return <BackLink href={`/events/${eventId}/map`}>マップ</BackLink>;
}

// key に bfcacheId を使う理由は、イベントの編集画面(event-editor.tsx)と同じ。

export function NewMap() {
  const { eventId } = useParams<Params>();
  return <NewMapForm key={useRouter().bfcacheId} eventId={eventId} />;
}

function NewMapForm({ eventId }: { eventId: string }) {
  const { state, retry } = useLoad(loadEvent, eventId);
  if (state.status !== "ready") return <LoadStatus status={state.status} retry={retry} />;
  return <MapForm event={state.data} />;
}

/** 登録と編集で同じ入力欄。 */
export function NameField(props: { defaultValue: string; disabled?: boolean }) {
  return <TextField {...props} label="名前" name="name" maxLength={MAP_NAME_MAX} autoComplete="off" required />;
}

/** 1日だけのイベントでは出さない。 */
export function DayField({ event, defaultValue, ...select }: { event: EventDetail; defaultValue: string | null; disabled?: boolean; hint?: string }) {
  if (event.days.length === 1) return null;
  return (
    <SelectField {...select} label="開催日" name="dayId" defaultValue={defaultValue ?? ""}>
      <NativeSelectOption value="">全日共通</NativeSelectOption>
      {event.days.map(({ id, label, date }) => (
        <NativeSelectOption key={id} value={id}>
          {label} {formatDate(date)}
        </NativeSelectOption>
      ))}
    </SelectField>
  );
}

/** 選んだ PDF。ID は、送り直しても同じマップになるよう、選んだときに決める。 */
type Picked = { file: File; name: string; mapId: string; imageIds: string[] };

function MapForm({ event }: { event: EventDetail }) {
  const labelId = useId();
  const showDay = useShowDay(event);
  const [picked, setPicked] = useState<Picked | null>(null);
  const [opening, setOpening] = useState(false);
  // 送り始めたら、続きから送り直せるよう、内容を変えられなくする。
  const [started, setStarted] = useState<{ name: string; dayId: string | null } | null>(null);
  const [sentPages, setSentPages] = useState(0);
  const [progress, setProgress] = useState("");
  const [error, setError] = useState("");
  const { sending, setSending, leave } = useSending();

  const pick = async ([file]: File[]) => {
    setError("");
    setPicked(null);
    setOpening(true);
    try {
      const count = await withPdf(file, async (pdf) => pdf.numPages);
      if (count > MAP_PAGES_MAX) {
        setError(`登録できるのは${MAP_PAGES_MAX}ページまでです(この PDF は${count}ページ)`);
      } else {
        const name = file.name.replace(/\.pdf$/i, "").slice(0, MAP_NAME_MAX);
        const imageIds = Array.from({ length: count }, () => crypto.randomUUID());
        setPicked({ file, name, mapId: crypto.randomUUID(), imageIds });
      }
    } catch (failure) {
      setError(pdfError(failure));
    }
    setOpening(false);
  };

  /** 失敗したときだけ、画面に出す文を返す。 */
  const send = async ({ file, mapId, imageIds }: Picked, input: { name: string; dayId: string | null }) => {
    const created = await createMap(event.id, { id: mapId, ...input, pageCount: imageIds.length });
    if ("error" in created) return created.error;
    try {
      return await withPdf(file, async (pdf) => {
        for (let index = sentPages; index < imageIds.length; index++) {
          setProgress(`登録しています…(${index + 1}/${imageIds.length}ページ)`);
          const image = await renderPage(pdf, index + 1);
          const target = { id: imageIds[index], kind: "map", targetId: mapId, pageNo: index + 1 } as const;
          const sent = await uploadImage(event.id, target, image);
          if (sent.result !== "saved") return sent.error;
          setSentPages(index + 1);
        }
      });
    } catch (failure) {
      return pdfError(failure);
    }
  };

  const save = async (submit: FormEvent<HTMLFormElement>) => {
    submit.preventDefault();
    if (sending) return;
    if (!picked) {
      setError("会場マップの PDF を選んでください");
      return;
    }
    const form = new FormData(submit.currentTarget);
    const input = started ?? {
      name: String(form.get("name") ?? "").trim(),
      dayId: String(form.get("dayId") ?? "") || null,
    };
    if (!input.name) {
      setError("マップの名前を入力してください");
      return;
    }
    setError("");
    setStarted(input);
    setSending(true);
    setProgress("登録しています…");
    const failure = await send(picked, input);
    setProgress("");
    // 途中まで登録できたときも、マップの画面に出す。
    discardLoaded(loadCircles, loadCircle);
    if (failure) {
      setSending(false);
      setError(failure);
      return;
    }
    showDay(input.dayId);
    leave(`/events/${event.id}/map?page=${picked.imageIds[0]}`);
  };

  return (
    <form method="post" onSubmit={save} className="flex flex-col gap-5">
      <div role="group" aria-labelledby={labelId} className="flex flex-col gap-2">
        <span id={labelId} className="font-bold">
          会場マップの PDF
        </span>
        {picked && (
          <p className="break-words">
            {picked.file.name}({picked.imageIds.length}ページ)
          </p>
        )}
        {!started && (
          <PickButton accept="application/pdf,.pdf" disabled={opening} onPick={pick}>
            {opening ? "開いています…" : picked ? "PDF を変える" : "PDF を選ぶ"}
          </PickButton>
        )}
      </div>
      {picked && (
        // PDF を選び直したら、名前もそのファイルのものに替える。
        <NameField key={picked.mapId} defaultValue={picked.name} disabled={started !== null} />
      )}
      <DayField event={event} defaultValue={null} disabled={started !== null} />
      <FieldError>{error}</FieldError>
      <SubmitButton disabled={sending || opening || !picked}>
        {progress || (started ? "続きから登録する" : "登録する")}
      </SubmitButton>
      <p className="text-sm">終わるまで、この画面を開いたままにしてください。</p>
    </form>
  );
}
