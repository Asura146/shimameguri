"use client";

import Link from "next/link";
import { type FormEvent, useState } from "react";
import { Field, inputClass, Labeled, SubmitButton } from "@/components/form-parts";
import { useSending } from "@/components/use-sending";
import type { EventDetail } from "@/features/events/api";
import { formatDate } from "@/features/events/format";
import { useSelectedDay } from "@/features/events/selected-day";
import { discardLoaded } from "@/features/events/use-load";
import { AUTHORS_MAX, CIRCLE_NAME_MAX, VISIT_ORDER_MAX } from "@/server/circle-rules";
import { MEMO_MAX } from "@/server/event-rules";
import {
  type CircleDetail,
  type CircleValues,
  createCircle,
  deleteCircle,
  loadCircle,
  loadCircles,
  updateCircle,
} from "./api";
import { parseVisitOrder, parseXHandle } from "./parse-input";
import { canPick, isHalfPicked, SpaceInput, SpaceModeSwitch, type SpaceValue } from "./space-input";
import { useSpaceMode } from "./space-mode";

/** 入力中の著者と配置。key は画面の中で行を見分けるためだけに使う。 */
type AuthorRow = { key: number; name: string; xHandle: string };
type Row = { key: number; id?: string; dayId: string; visitOrder: string; memo: string } & SpaceValue;

const nextKey = (rows: { key: number }[]) => Math.max(...rows.map((row) => row.key)) + 1;
const emptyAuthor = (key: number): AuthorRow => ({ key, name: "", xHandle: "" });
const emptyRow = (key: number, dayId: string): Row => ({ key, dayId, spaceRaw: "", pick: null, visitOrder: "", memo: "" });

/** circle が無ければ、新しく登録する画面になる。 */
export function CircleForm({ event: loadedEvent, circle: loadedCircle }: { event: EventDetail; circle?: CircleDetail }) {
  // 開いたときのまま持つ。理由はイベントの編集(event-form.tsx)と同じ。
  const [{ event, circle }] = useState({ event: loadedEvent, circle: loadedCircle });
  const eventHref = `/events/${event.id}`;
  const selectedDay = useSelectedDay(event);
  const savedMode = useSpaceMode();
  const pickable = canPick(event.template);
  const spaceMode = pickable ? savedMode : "text";
  const [authors, setAuthors] = useState<AuthorRow[]>(() =>
    circle?.authors.length ? circle.authors.map((author, key) => ({ key, ...author })) : [emptyAuthor(0)],
  );
  const [rows, setRows] = useState<Row[]>(
    () =>
      circle?.exhibits.map(({ id, dayId, spaceRaw, visitOrder, memo }, key) => ({
        key,
        id,
        dayId,
        spaceRaw,
        pick: null,
        visitOrder: visitOrder?.toString() ?? "",
        memo,
      })) ?? [emptyRow(0, selectedDay?.id ?? "")],
  );
  // やり直しても同じサークルになるよう、フォームごとに1回だけ決める。
  const [newId] = useState(() => crypto.randomUUID());
  const [error, setError] = useState("");
  const [alreadyCreated, setAlreadyCreated] = useState(false);
  const { sending, setSending, leave } = useSending();

  const changeAuthor = (key: number, change: Partial<AuthorRow>) =>
    setAuthors(authors.map((author) => (author.key === key ? { ...author, ...change } : author)));
  const changeRow = (key: number, change: Partial<Row>) =>
    setRows(rows.map((row) => (row.key === key ? { ...row, ...change } : row)));
  const addRow = () => {
    const unused = event.days.find((day) => rows.every((row) => row.dayId !== day.id));
    setRows([...rows, emptyRow(nextKey(rows), unused?.id ?? "")]);
  };

  const readInput = (form: FormData): CircleValues | string => {
    const name = String(form.get("name")).trim();
    if (!name) return "サークル名を入力してください";
    const authorInputs: CircleValues["authors"] = [];
    for (const author of authors) {
      const xHandle = parseXHandle(author.xHandle);
      if (xHandle === undefined) return "X ID は、英数字と _ の15文字までか、プロフィールの URL で入力してください";
      // 何も書いていない欄は、無かったことにする。
      if (author.name.trim() || xHandle) authorInputs.push({ name: author.name, xHandle });
    }
    if (new Set(rows.map((row) => row.dayId)).size < rows.length) return "同じ開催日の配置が2つあります";
    const exhibits: CircleValues["exhibits"] = [];
    for (const row of rows) {
      const { id, dayId, spaceRaw, visitOrder: orderText, memo } = row;
      if (spaceMode === "pick" && isHalfPicked(row, event.template)) {
        return "スペース番号を読み取れません。ホール・ブロック(1文字)・番号(2桁まで)・a/b をすべて入れてください。未定なら、ホール・ブロック・番号を空にしてください";
      }
      const visitOrder = parseVisitOrder(orderText);
      if (visitOrder === undefined) return `巡回順は、1から${VISIT_ORDER_MAX}までの数字で入力してください`;
      exhibits.push({ id, dayId, spaceRaw, visitOrder, memo });
    }
    return { name, authors: authorInputs, exhibits };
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
    const result = circle
      ? await updateCircle(event.id, circle.id, { ...input, version: circle.version })
      : await createCircle(event.id, { ...input, id: newId });
    if ("error" in result) {
      setSending(false);
      if (!circle && result.status === 409) {
        discardLoaded(loadCircles, loadCircle);
        setAlreadyCreated(true);
      } else {
        setError(result.error);
      }
      return;
    }
    discardLoaded(loadCircles, loadCircle);
    // 続けて登録しやすいよう、登録したあとは一覧のあるイベントの画面に戻る。
    leave(circle ? `${eventHref}/circles/${circle.id}` : eventHref);
  };

  const remove = async (target: CircleDetail) => {
    if (!confirm(`「${target.name}」を、すべての開催日から削除します。登録した頒布物と購入の記録も消えます。元に戻せません。`)) return;
    setError("");
    setSending(true);
    const failure = await deleteCircle(event.id, target.id);
    if (failure) {
      setSending(false);
      setError(failure);
      return;
    }
    discardLoaded(loadCircles, loadCircle);
    leave(eventHref);
  };

  return (
    <form method="post" onSubmit={save} className="flex flex-col gap-5">
      <Field label="サークル名" name="name" defaultValue={circle?.name} maxLength={CIRCLE_NAME_MAX} required />
      <fieldset className="flex flex-col gap-3">
        <legend className="mb-1 font-bold">著者</legend>
        {authors.map((author) => (
          <div key={author.key} className="flex flex-col gap-3 rounded-xl bg-white p-4 shadow-sm">
            <Field
              label="著者名"
              value={author.name}
              onChange={(change) => changeAuthor(author.key, { name: change.target.value })}
              maxLength={CIRCLE_NAME_MAX}
            />
            <Field
              label="X ID"
              value={author.xHandle}
              onChange={(change) => changeAuthor(author.key, { xHandle: change.target.value })}
              hint="プロフィールの URL を貼っても入ります"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
            />
            {authors.length > 1 && (
              <button
                type="button"
                onClick={() => setAuthors(authors.filter(({ key }) => key !== author.key))}
                className="min-h-11 self-end font-bold text-red-700"
              >
                この著者を外す
              </button>
            )}
          </div>
        ))}
        {authors.length < AUTHORS_MAX && (
          <button
            type="button"
            onClick={() => setAuthors([...authors, emptyAuthor(nextKey(authors))])}
            className="min-h-12 rounded-xl border border-foreground/40 bg-white font-bold"
          >
            著者を追加
          </button>
        )}
      </fieldset>
      <fieldset className="flex flex-col gap-3">
        <legend className="mb-1 font-bold">配置</legend>
        {pickable && <SpaceModeSwitch mode={spaceMode} />}
        {rows.map((row) => (
          <div key={row.key} className="flex flex-col gap-3 rounded-xl bg-white p-4 shadow-sm">
            {event.days.length > 1 && (
              <Labeled label="開催日">
                <select
                  value={row.dayId}
                  onChange={(change) => changeRow(row.key, { dayId: change.target.value })}
                  className={inputClass}
                  required
                >
                  <option value="" disabled>
                    選んでください
                  </option>
                  {event.days.map((day) => (
                    <option key={day.id} value={day.id}>
                      {day.label} {formatDate(day.date)}
                    </option>
                  ))}
                </select>
              </Labeled>
            )}
            <SpaceInput
              template={event.template}
              mode={spaceMode}
              value={row}
              onChange={({ spaceRaw, pick }) => changeRow(row.key, { spaceRaw, pick })}
            />
            <Field
              label="巡回順"
              value={row.visitOrder}
              onChange={(change) => changeRow(row.key, { visitOrder: change.target.value })}
              inputMode="numeric"
              hint="回る順番の数字。決めていなければ空のまま"
            />
            <Labeled label="メモ">
              <textarea
                value={row.memo}
                onChange={(change) => changeRow(row.key, { memo: change.target.value })}
                maxLength={MEMO_MAX}
                rows={3}
                placeholder="列の場所、頒布開始時間など"
                className={`${inputClass} py-3`}
              />
            </Labeled>
            {rows.length > 1 && (
              <button
                type="button"
                onClick={() => setRows(rows.filter(({ key }) => key !== row.key))}
                className="min-h-11 self-end font-bold text-red-700"
              >
                この配置を外す
              </button>
            )}
          </div>
        ))}
        {rows.length < event.days.length && (
          <button type="button" onClick={addRow} className="min-h-12 rounded-xl border border-foreground/40 bg-white font-bold">
            別の日の配置を追加
          </button>
        )}
      </fieldset>
      <p role="alert" className="text-red-700 empty:hidden">
        {error}
      </p>
      {alreadyCreated && (
        <div role="alert" className="flex flex-col gap-2 rounded-xl border border-red-700 bg-white p-4">
          <p>前の送信で、サークルは登録済みです。いまの入力は保存していません。直すときは、登録済みのサークルを編集してください。</p>
          <Link href={`${eventHref}/circles/${newId}`} replace className="flex min-h-11 items-center self-start font-bold text-accent">
            登録済みのサークルを開く
          </Link>
        </div>
      )}
      <SubmitButton disabled={sending}>{circle ? "保存する" : "登録する"}</SubmitButton>
      {circle && (
        <button
          type="button"
          onClick={() => remove(circle)}
          disabled={sending}
          className="min-h-12 rounded-xl border border-red-700 font-bold text-red-700 disabled:opacity-60"
        >
          このサークルを削除
        </button>
      )}
    </form>
  );
}
