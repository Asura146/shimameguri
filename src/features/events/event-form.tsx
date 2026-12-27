"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { Field, inputClass, Labeled, SubmitButton } from "@/components/form-parts";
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
import { selectDay } from "./selected-day";
import { discardLoaded } from "./use-load";

/** 入力中の開催日。key は画面の中で行を見分けるためだけに使う。 */
type DayRow = { key: number; id?: string; date: string; budget: string };

const yenText = (amount: number | null) => amount?.toString() ?? "";
const BUDGET_ERROR = `予算は、${formatYen(BUDGET_MAX)}までの数字で入力してください`;

/** event が無ければ、新しく作る画面になる。 */
export function EventForm({ templates, event: loaded }: { templates: EventTemplate[]; event?: EventDetail }) {
  // 開いたときのまま持つ。読み直したものに替えると、version だけ新しくなり、古い入力で上書きできてしまう。
  const [event] = useState(loaded);
  const router = useRouter();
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
  const [sending, setSending] = useState(false);

  // 応答を待つ間にほかの画面へ移っていたら、そこから勝手に移動させない。
  const visible = useRef(false);
  useEffect(() => {
    visible.current = true;
    return () => {
      visible.current = false;
    };
  }, []);

  /** 移動するときは送信中のままにして、画面が切り替わる前にもう一度押されるのを防ぐ。 */
  const leave = (href: string) => {
    if (visible.current) router.replace(href);
    else setSending(false);
  };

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
        discardLoaded(loadEvents, loadEvent);
        setAlreadyCreated(true);
      } else {
        setError(result.error);
      }
      return;
    }
    discardLoaded(loadEvents, loadEvent);
    leave(`/events/${result.id}`);
  };

  const remove = async (target: EventDetail) => {
    if (!confirm(`「${target.name}」を削除します。元に戻せません。`)) return;
    setError("");
    setSending(true);
    const failure = await deleteEvent(target.id);
    if (failure) {
      setSending(false);
      setError(failure);
      return;
    }
    discardLoaded(loadEvents, loadEvent);
    selectDay(target.id, null);
    leave("/");
  };

  return (
    <form method="post" onSubmit={save} className="flex flex-col gap-5">
      <Field label="名前" name="name" defaultValue={event?.name} maxLength={EVENT_NAME_MAX} placeholder="例: コミックマーケット" required />
      <Field label="会場" name="venue" defaultValue={event?.venue} maxLength={VENUE_MAX} />
      <Labeled label="テンプレート" hint="スペース番号の書き方が変わります。コミケ以外は汎用を選んでください">
        <select name="templateId" defaultValue={event?.template.id} className={inputClass}>
          {templates.map((template) => (
            <option key={template.id} value={template.id}>
              {template.name}
            </option>
          ))}
        </select>
      </Labeled>
      <Field label="イベント全体の予算(円)" name="budget" defaultValue={yenText(event?.budget ?? null)} inputMode="numeric" />
      <fieldset className="flex flex-col gap-3">
        <legend className="mb-1 font-bold">開催日</legend>
        {days.map((day) => (
          <div key={day.key} className="flex flex-col gap-3 rounded-xl bg-white p-4 shadow-sm">
            <Field
              label="日付"
              type="date"
              value={day.date}
              onChange={(change) => changeDay(day.key, { date: change.target.value })}
              min={DATE_MIN}
              max={DATE_MAX}
              required
            />
            <Field
              label="この日の予算(円)"
              value={day.budget}
              onChange={(change) => changeDay(day.key, { budget: change.target.value })}
              inputMode="numeric"
            />
            {days.length > 1 && (
              <button
                type="button"
                onClick={() => setDays(days.filter(({ key }) => key !== day.key))}
                className="min-h-11 self-end font-bold text-red-700"
              >
                この日を外す
              </button>
            )}
          </div>
        ))}
        {days.length < DAYS_MAX && (
          <button type="button" onClick={addDay} className="min-h-12 rounded-xl border border-foreground/40 bg-white font-bold">
            開催日を追加
          </button>
        )}
      </fieldset>
      <Labeled label="メモ">
        <textarea name="memo" defaultValue={event?.memo} maxLength={MEMO_MAX} rows={4} className={`${inputClass} py-3`} />
      </Labeled>
      <p role="alert" className="text-red-700 empty:hidden">
        {error}
      </p>
      {alreadyCreated && (
        <div role="alert" className="flex flex-col gap-2 rounded-xl border border-red-700 bg-white p-4">
          <p>前の送信で、イベントは作成済みです。いまの入力は保存していません。直すときは、作成済みのイベントを編集してください。</p>
          <Link href={`/events/${newId}`} replace className="flex min-h-11 items-center self-start font-bold text-accent">
            作成済みのイベントを開く
          </Link>
        </div>
      )}
      <SubmitButton disabled={sending}>{event ? "保存する" : "作る"}</SubmitButton>
      {event && (
        <button
          type="button"
          onClick={() => remove(event)}
          disabled={sending}
          className="min-h-12 rounded-xl border border-red-700 font-bold text-red-700 disabled:opacity-60"
        >
          このイベントを削除
        </button>
      )}
    </form>
  );
}
