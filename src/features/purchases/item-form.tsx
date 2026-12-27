"use client";

import Link from "next/link";
import { type FormEvent, useState } from "react";
import { Field, inputClass, Labeled, SubmitButton } from "@/components/form-parts";
import { useSending } from "@/components/use-sending";
import { type CircleDetail, loadCircle, loadCircles } from "@/features/circles/api";
import type { EventDetail } from "@/features/events/api";
import { formatDate, formatYen, parseYen } from "@/features/events/format";
import { discardLoaded } from "@/features/events/use-load";
import { ITEM_KINDS, ITEM_TITLE_MAX, PRICE_MAX, PRIORITIES, QTY_MAX } from "@/server/item-rules";
import { createItem, deleteItem, type ItemValues, type Purchase, updateItem } from "./api";
import { KIND_LABELS, PRIORITY_LABELS } from "./labels";
import { parseQty } from "./parse-qty";

/** purchase が無ければ、新しく登録する画面になる。 */
export function ItemForm({
  event,
  circle,
  purchase: loaded,
  exhibitId,
}: {
  event: EventDetail;
  circle: CircleDetail;
  purchase?: Purchase;
  /** 初めに選んでおく配置。 */
  exhibitId: string;
}) {
  // 開いたときのまま持つ。理由はイベントの編集(event-form.tsx)と同じ。
  const [purchase] = useState(loaded);
  const item = purchase?.item;
  const circleHref = `/events/${event.id}/circles/${circle.id}`;
  // やり直しても同じ頒布物になるよう、フォームごとに1回だけ決める。
  const [newIds] = useState(() => ({ id: crypto.randomUUID(), purchaseId: crypto.randomUUID() }));
  const [error, setError] = useState("");
  const [alreadyCreated, setAlreadyCreated] = useState(false);
  const { sending, setSending, leave } = useSending();

  const readInput = (form: FormData): ItemValues | string => {
    const title = String(form.get("title")).trim();
    if (!title) return "タイトルを入力してください";
    const price = parseYen(String(form.get("price")));
    if (price === undefined || (price ?? 0) > PRICE_MAX) {
      return `価格は、${formatYen(PRICE_MAX)}までの数字で入力してください`;
    }
    const qty = parseQty(String(form.get("qty")));
    if (qty === undefined) return `数量は、1から${QTY_MAX}までの数字で入力してください`;
    return {
      exhibitId: circle.exhibits.length > 1 ? String(form.get("exhibitId")) : circle.exhibits[0].id,
      title,
      kind: form.get("kind") as ItemValues["kind"],
      price,
      qty,
      priority: form.get("priority") as ItemValues["priority"],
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
    const result = item
      ? await updateItem(event.id, item.id, { ...input, version: item.version })
      : await createItem(event.id, { ...input, ...newIds });
    if ("error" in result) {
      setSending(false);
      if (!item && result.status === 409) {
        discardLoaded(loadCircles, loadCircle);
        setAlreadyCreated(true);
      } else {
        setError(result.error);
      }
      return;
    }
    discardLoaded(loadCircles, loadCircle);
    leave(circleHref);
  };

  const remove = async ({ id, title }: Purchase["item"]) => {
    if (!confirm(`「${title}」を、購入の記録ごと削除します。元に戻せません。`)) return;
    setError("");
    setSending(true);
    const failure = await deleteItem(event.id, id);
    if (failure) {
      setSending(false);
      setError(failure);
      return;
    }
    discardLoaded(loadCircles, loadCircle);
    leave(circleHref);
  };

  return (
    <form method="post" onSubmit={save} className="flex flex-col gap-5">
      <p className="font-bold break-words">{circle.name}</p>
      {circle.exhibits.length > 1 && (
        <Labeled label="開催日">
          <select name="exhibitId" defaultValue={item?.exhibitId ?? exhibitId} className={inputClass}>
            {circle.exhibits.map(({ id, dayId }) => {
              const day = event.days.find((candidate) => candidate.id === dayId);
              return (
                <option key={id} value={id}>
                  {day && `${day.label} ${formatDate(day.date)}`}
                </option>
              );
            })}
          </select>
        </Labeled>
      )}
      <Field label="タイトル" name="title" defaultValue={item?.title} maxLength={ITEM_TITLE_MAX} required />
      <Labeled label="種別">
        <select name="kind" defaultValue={item?.kind} className={inputClass}>
          {ITEM_KINDS.map((kind) => (
            <option key={kind} value={kind}>
              {KIND_LABELS[kind]}
            </option>
          ))}
        </select>
      </Labeled>
      <Field
        label="価格(1つ)"
        name="price"
        defaultValue={item?.price?.toString()}
        inputMode="numeric"
        hint="円。分からなければ空のまま"
      />
      <Field label="数量" name="qty" defaultValue={purchase?.qty ?? 1} inputMode="numeric" required />
      <Labeled label="優先度">
        <select name="priority" defaultValue={purchase?.priority ?? "want"} className={inputClass}>
          {PRIORITIES.map((priority) => (
            <option key={priority} value={priority}>
              {PRIORITY_LABELS[priority]}
            </option>
          ))}
        </select>
      </Labeled>
      <p role="alert" className="text-red-700 empty:hidden">
        {error}
      </p>
      {alreadyCreated && (
        <div role="alert" className="flex flex-col gap-2 rounded-xl border border-red-700 bg-white p-4">
          <p>前の送信で、頒布物は登録済みです。いまの入力は保存していません。直すときは、登録済みの頒布物を編集してください。</p>
          <Link href={circleHref} replace className="flex min-h-11 items-center self-start font-bold text-accent">
            サークルの画面で確かめる
          </Link>
        </div>
      )}
      <SubmitButton disabled={sending}>{item ? "保存する" : "登録する"}</SubmitButton>
      {item && (
        <button
          type="button"
          onClick={() => remove(item)}
          disabled={sending}
          className="min-h-12 rounded-xl border border-red-700 font-bold text-red-700 disabled:opacity-60"
        >
          この頒布物を削除
        </button>
      )}
    </form>
  );
}
