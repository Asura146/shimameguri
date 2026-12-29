"use client";

import { type FormEvent, useState } from "react";
import { DeleteButton } from "@/components/delete-button";
import { AlreadyCreated, SelectField, SubmitButton, TextareaField, TextField } from "@/components/form-parts";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { FieldError, FieldLegend, FieldSet } from "@/components/ui/field";
import { NativeSelectOption } from "@/components/ui/native-select";
import { useSending } from "@/components/use-sending";
import { loadCircles } from "@/features/circles/api";
import { BUDGET_MAX, DATE_MAX, DATE_MIN, DAYS_MAX, EVENT_NAME_MAX, MEMO_MAX, VENUE_MAX } from "@/server/event-rules";
import {
  createEvent,
  deleteEvent,
  type EventDetail,
  type EventTemplate,
  type EventValues,
  loadEvent,
  loadEvents,
  updateEvent,
} from "./api";
import { formatYen, nextDate, parseYen } from "./format";
import { forgetDay } from "./selected-day";
import { discardLoaded } from "./use-load";
import { forgetEvent } from "@/features/offline/saved-events";

/** 入力中の開催日。key は画面の中で行を見分けるためだけに使う。 */
type DayRow = { key: number; id?: string; date: string; budget: string };

const yenText = (amount: number | null) => amount?.toString() ?? "";
const BUDGET_ERROR = `予算は、${formatYen(BUDGET_MAX)}までの数字で入力してください`;

/** event が無ければ、新しく作る画面になる。 */
export function EventForm({ templates, event: loaded }: { templates: EventTemplate[]; event?: EventDetail }) {
  // 開いたときのまま持つ。読み直したものに替えると、version だけ新しくなり、古い入力で上書きできてしまう。
  const [event] = useState(loaded);
  const [days, setDays] = useState<DayRow[]>(
    () =>
      event?.days.map(({ id, date, budget }, key) => ({ key, id, date, budget: yenText(budget) })) ?? [
        { key: 0, date: "", budget: "" },
      ],
  );
  // やり直しても同じイベントになるよう、フォームごとに1回だけ決める。
  const [newId] = useState(() => crypto.randomUUID());
  const [error, setError] = useState("");
  const [alreadyCreated, setAlreadyCreated] = useState(false);
  const { sending, setSending, leave } = useSending();

  const changeDay = (key: number, change: Partial<DayRow>) =>
    setDays(days.map((day) => (day.key === key ? { ...day, ...change } : day)));
  const addDay = () => {
    const last = days.reduce((latest, day) => (day.date > latest ? day.date : latest), "");
    const key = Math.max(...days.map((day) => day.key)) + 1;
    setDays([...days, { key, date: last && nextDate(last), budget: "" }]);
  };

  const readInput = (form: FormData): EventValues | string => {
    const name = String(form.get("name")).trim();
    if (!name) return "名前を入力してください";
    if (new Set(days.map((day) => day.date)).size < days.length) return "同じ開催日が2つあります";
    const budget = parseYen(String(form.get("budget")));
    if (budget === undefined) return BUDGET_ERROR;
    const dayInputs: EventValues["days"] = [];
    for (const day of days) {
      const dayBudget = parseYen(day.budget);
      if (dayBudget === undefined) return BUDGET_ERROR;
      dayInputs.push({ id: day.id, date: day.date, budget: dayBudget });
    }
    return {
      name,
      venue: String(form.get("venue")),
      memo: String(form.get("memo")),
      templateId: String(form.get("templateId")),
      budget,
      days: dayInputs,
    };
  };

  const save = async (submit: FormEvent<HTMLFormElement>) => {
    submit.preventDefault();
    const input = readInput(new FormData(submit.currentTarget));
    if (typeof input === "string") {
      setError(input);
      return;
    }
    setError("");
    setAlreadyCreated(false);
    setSending(true);
    const result = event
      ? await updateEvent(event.id, { ...input, version: event.version })
      : await createEvent({ ...input, id: newId });
    if ("error" in result) {
      setSending(false);
      if (!event && result.status === 409) {
        discardLoaded(loadEvents, loadEvent, loadCircles);
        setAlreadyCreated(true);
      } else {
        setError(result.error);
      }
      return;
    }
    discardLoaded(loadEvents, loadEvent, loadCircles);
    leave(`/events/${result.id}`);
  };

  const remove = async (target: EventDetail) => {
    setError("");
    setSending(true);
    const failure = await deleteEvent(target.id);
    if (failure) {
      setSending(false);
      setError(failure);
      return;
    }
    discardLoaded(loadEvents, loadEvent, loadCircles);
    forgetDay(target.id);
    // 消せなくても、次に開いたときに見つからないと分かれば消える。
    void forgetEvent(target.id).catch(() => {});
    leave("/");
  };

  return (
    <form method="post" onSubmit={save} className="flex flex-col gap-5">
      <TextField
        label="名前"
        name="name"
        defaultValue={event?.name}
        maxLength={EVENT_NAME_MAX}
        placeholder="例: コミックマーケット"
        required
      />
      <TextField label="会場" name="venue" defaultValue={event?.venue} maxLength={VENUE_MAX} />
      <SelectField
        label="テンプレート"
        hint="スペース番号の書き方が変わります。コミケ以外は汎用を選んでください"
        name="templateId"
        defaultValue={event?.template.id}
      >
        {templates.map((template) => (
          <NativeSelectOption key={template.id} value={template.id}>
            {template.name}
          </NativeSelectOption>
        ))}
      </SelectField>
      <TextField
        label="イベント全体の予算(円)"
        name="budget"
        defaultValue={yenText(event?.budget ?? null)}
        inputMode="numeric"
      />
      <FieldSet className="gap-3">
        <FieldLegend>開催日</FieldLegend>
        {days.map((day) => (
          <Card key={day.key} className="gap-3 px-4">
            <TextField
              label="日付"
              type="date"
              value={day.date}
              onChange={(change) => changeDay(day.key, { date: change.target.value })}
              min={DATE_MIN}
              max={DATE_MAX}
              required
            />
            <TextField
              label="この日の予算(円)"
              value={day.budget}
              onChange={(change) => changeDay(day.key, { budget: change.target.value })}
              inputMode="numeric"
            />
            {days.length > 1 && (
              <Button
                variant="link"
                size="inline"
                onClick={() => setDays(days.filter(({ key }) => key !== day.key))}
                className="self-end text-destructive"
              >
                この日を外す
              </Button>
            )}
          </Card>
        ))}
        {days.length < DAYS_MAX && (
          <Button variant="outline" onClick={addDay}>
            開催日を追加
          </Button>
        )}
      </FieldSet>
      <TextareaField label="メモ" name="memo" defaultValue={event?.memo} maxLength={MEMO_MAX} rows={4} />
      <FieldError>{error}</FieldError>
      {alreadyCreated && (
        <AlreadyCreated href={`/events/${newId}`} linkText="作成済みのイベントを開く">
          前の送信で、イベントは作成済みです。いまの入力は保存していません。直すときは、作成済みのイベントを編集してください。
        </AlreadyCreated>
      )}
      <SubmitButton disabled={sending}>{event ? "保存する" : "作る"}</SubmitButton>
      {event && (
        <DeleteButton
          title={`「${event.name}」を削除しますか?`}
          description="グループに共有していたら、グループの人からも見えなくなります。元に戻せません。"
          disabled={sending}
          onDelete={() => remove(event)}
        >
          このイベントを削除
        </DeleteButton>
      )}
    </form>
  );
}
