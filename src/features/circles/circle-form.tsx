"use client";

import { type FormEvent, useState } from "react";
import { DeleteButton } from "@/components/delete-button";
import { AlreadyCreated, SelectField, SubmitButton, TextareaField, TextField } from "@/components/form-parts";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { FieldError, FieldLegend, FieldSet } from "@/components/ui/field";
import { NativeSelectOption } from "@/components/ui/native-select";
import { useSending } from "@/components/use-sending";
import type { EventDetail } from "@/features/events/api";
import { formatDate } from "@/features/events/format";
import { useSelectedDay } from "@/features/events/selected-day";
import { discardLoaded } from "@/features/events/use-load";
import { ImageField, useImageField } from "@/features/images/image-field";
import { AUTHORS_MAX, CIRCLE_NAME_MAX, VISIT_ORDER_MAX } from "@/server/circle-rules";
import { MEMO_MAX } from "@/server/event-rules";
import { type CircleDetail, type CircleValues, createCircle, deleteCircle, loadCircle, loadCircles, updateCircle } from "./api";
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
  const icon = useImageField(event.id, "icon", circle?.iconImageId ?? null);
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
    // 編集では画像を先に送る。先に内容を保存すると、画像だけ失敗したときに押し直しても保存できなくなる。
    const iconError = circle && (await icon.apply(circle.id));
    if (iconError) {
      setSending(false);
      setError(iconError);
      return;
    }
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
    const newIconError = !circle && (await icon.apply(newId));
    if (newIconError) {
      setSending(false);
      setError(`サークルは登録しました。${newIconError}(もう一度「登録する」を押すと、画像だけを送り直します)`);
      return;
    }
    discardLoaded(loadCircles, loadCircle);
    // 続けて登録しやすいよう、登録したあとは一覧のあるイベントの画面に戻る。
    leave(circle ? `${eventHref}/circles/${circle.id}` : eventHref);
  };

  const remove = async (target: CircleDetail) => {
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
      <TextField label="サークル名" name="name" defaultValue={circle?.name} maxLength={CIRCLE_NAME_MAX} required />
      <ImageField label="アイコン" field={icon} eventId={event.id} />
      <FieldSet className="gap-3">
        <FieldLegend>著者</FieldLegend>
        {authors.map((author) => (
          <Card key={author.key} className="gap-3 px-4">
            <TextField
              label="著者名"
              value={author.name}
              onChange={(change) => changeAuthor(author.key, { name: change.target.value })}
              maxLength={CIRCLE_NAME_MAX}
            />
            <TextField
              label="X ID"
              value={author.xHandle}
              onChange={(change) => changeAuthor(author.key, { xHandle: change.target.value })}
              hint="プロフィールの URL を貼っても入ります"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
            />
            {authors.length > 1 && (
              <Button
                variant="link"
                size="inline"
                onClick={() => setAuthors(authors.filter(({ key }) => key !== author.key))}
                className="self-end text-destructive"
              >
                この著者を外す
              </Button>
            )}
          </Card>
        ))}
        {authors.length < AUTHORS_MAX && (
          <Button variant="outline" onClick={() => setAuthors([...authors, emptyAuthor(nextKey(authors))])}>
            著者を追加
          </Button>
        )}
      </FieldSet>
      <FieldSet className="gap-3">
        <FieldLegend>配置</FieldLegend>
        {pickable && <SpaceModeSwitch mode={spaceMode} />}
        {rows.map((row) => (
          <Card key={row.key} className="gap-3 px-4">
            {event.days.length > 1 && (
              <SelectField
                label="開催日"
                value={row.dayId}
                onChange={(change) => changeRow(row.key, { dayId: change.target.value })}
                required
              >
                <NativeSelectOption value="" disabled>
                  選んでください
                </NativeSelectOption>
                {event.days.map((day) => (
                  <NativeSelectOption key={day.id} value={day.id}>
                    {day.label} {formatDate(day.date)}
                  </NativeSelectOption>
                ))}
              </SelectField>
            )}
            <SpaceInput
              template={event.template}
              mode={spaceMode}
              value={row}
              onChange={({ spaceRaw, pick }) => changeRow(row.key, { spaceRaw, pick })}
            />
            <TextField
              label="巡回順"
              value={row.visitOrder}
              onChange={(change) => changeRow(row.key, { visitOrder: change.target.value })}
              inputMode="numeric"
              hint="回る順番の数字。決めていなければ空のまま"
            />
            <TextareaField
              label="メモ"
              value={row.memo}
              onChange={(change) => changeRow(row.key, { memo: change.target.value })}
              maxLength={MEMO_MAX}
              rows={3}
              placeholder="列の場所、頒布開始時間など"
            />
            {rows.length > 1 && (
              <Button
                variant="link"
                size="inline"
                onClick={() => setRows(rows.filter(({ key }) => key !== row.key))}
                className="self-end text-destructive"
              >
                この配置を外す
              </Button>
            )}
          </Card>
        ))}
        {rows.length < event.days.length && (
          <Button variant="outline" onClick={addRow}>
            別の日の配置を追加
          </Button>
        )}
      </FieldSet>
      <FieldError>{error}</FieldError>
      {alreadyCreated && (
        <AlreadyCreated href={`${eventHref}/circles/${newId}`} linkText="登録済みのサークルを開く">
          前の送信で、サークルは登録済みです。いまの入力は保存していません。直すときは、登録済みのサークルを編集してください。
        </AlreadyCreated>
      )}
      <SubmitButton disabled={sending}>{circle ? "保存する" : "登録する"}</SubmitButton>
      {circle && (
        <DeleteButton
          title={`「${circle.name}」を削除しますか?`}
          description="すべての開催日から削除します。登録した頒布物とお品書き、購入の記録も消えます(突発購入の記録は残ります)。元に戻せません。"
          disabled={sending}
          onDelete={() => remove(circle)}
        >
          このサークルを削除
        </DeleteButton>
      )}
    </form>
  );
}
