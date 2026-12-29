"use client";

import { type FormEvent, useState } from "react";
import { DeleteButton } from "@/components/delete-button";
import { AlreadyCreated, SelectField, SubmitButton, TextField } from "@/components/form-parts";
import { FieldError } from "@/components/ui/field";
import { NativeSelectOption } from "@/components/ui/native-select";
import { useSending } from "@/components/use-sending";
import { type CircleDetail, loadCircle, loadCircles } from "@/features/circles/api";
import type { EventDetail } from "@/features/events/api";
import { formatDate, formatYen, parseYen } from "@/features/events/format";
import { discardLoaded } from "@/features/events/use-load";
import { ImageField, useImageField } from "@/features/images/image-field";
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
  const image = useImageField(event.id, "item", item?.imageId ?? null);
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
    // 画像を先に送る理由は、サークルの編集(circle-form.tsx)と同じ。
    const imageError = item && (await image.apply(item.id));
    if (imageError) {
      setSending(false);
      setError(imageError);
      return;
    }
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
    const newImageError = !item && (await image.apply(newIds.id));
    if (newImageError) {
      setSending(false);
      setError(`頒布物は登録しました。${newImageError}(もう一度「登録する」を押すと、画像だけを送り直します)`);
      return;
    }
    discardLoaded(loadCircles, loadCircle);
    leave(circleHref);
  };

  const remove = async ({ id }: Purchase["item"]) => {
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
        <SelectField label="開催日" name="exhibitId" defaultValue={item?.exhibitId ?? exhibitId}>
          {circle.exhibits.map(({ id, dayId }) => {
            const day = event.days.find((candidate) => candidate.id === dayId);
            return (
              <NativeSelectOption key={id} value={id}>
                {day && `${day.label} ${formatDate(day.date)}`}
              </NativeSelectOption>
            );
          })}
        </SelectField>
      )}
      <TextField label="タイトル" name="title" defaultValue={item?.title} maxLength={ITEM_TITLE_MAX} required />
      <SelectField label="種別" name="kind" defaultValue={item?.kind}>
        {ITEM_KINDS.map((kind) => (
          <NativeSelectOption key={kind} value={kind}>
            {KIND_LABELS[kind]}
          </NativeSelectOption>
        ))}
      </SelectField>
      <TextField
        label="価格(1つ)"
        name="price"
        defaultValue={item?.price?.toString()}
        inputMode="numeric"
        hint="円。分からなければ空のまま"
      />
      <TextField label="数量" name="qty" defaultValue={purchase?.qty ?? 1} inputMode="numeric" required />
      <SelectField label="優先度" name="priority" defaultValue={purchase?.priority ?? "want"}>
        {PRIORITIES.map((priority) => (
          <NativeSelectOption key={priority} value={priority}>
            {PRIORITY_LABELS[priority]}
          </NativeSelectOption>
        ))}
      </SelectField>
      <ImageField label="画像" field={image} eventId={event.id} />
      {purchase?.errand?.requestStatus === "accepted" && (
        <p className="text-sm break-words">
          {purchase.errand.assignee.name}さんにお使いを頼んでいます。タイトル・価格・数量・開催日を変えると返事待ちに戻り、もう一度承諾してもらうことになります。
        </p>
      )}
      <FieldError>{error}</FieldError>
      {alreadyCreated && (
        <AlreadyCreated href={circleHref} linkText="サークルの画面で確かめる">
          前の送信で、頒布物は登録済みです。いまの入力は保存していません。直すときは、登録済みの頒布物を編集してください。
        </AlreadyCreated>
      )}
      <SubmitButton disabled={sending}>{item ? "保存する" : "登録する"}</SubmitButton>
      {item && (
        <DeleteButton
          title={`「${item.title}」を削除しますか?`}
          description="購入の記録も消えます(突発購入の記録は残ります)。元に戻せません。"
          disabled={sending}
          onDelete={() => remove(item)}
        >
          この頒布物を削除
        </DeleteButton>
      )}
    </form>
  );
}
