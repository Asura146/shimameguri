import Link from "next/link";
import { useState } from "react";
import { SelectField, TextField } from "@/components/form-parts";
import { buttonVariants } from "@/components/ui/button";
import { NativeSelectOption } from "@/components/ui/native-select";
import type { EventDetail } from "@/features/events/api";
import { formatDate, formatYen, parseYen } from "@/features/events/format";
import type { Buying } from "@/features/purchases/api";
import { parseQty } from "@/features/purchases/parse-qty";
import { cn } from "@/lib/utils";
import { ERRAND_FALLBACKS } from "@/server/errand-rules";
import { BUDGET_MAX } from "@/server/event-rules";
import { QTY_MAX } from "@/server/item-rules";
import type { Candidate, ErrandTerms } from "./api";
import { FALLBACK_LABELS, REASON_LABELS } from "./labels";

// 1つずつ頼む画面と、まとめて頼む画面で同じ部分。

export function AssigneeField({ candidates }: { candidates: Candidate[] }) {
  return (
    <SelectField label="頼む相手" name="assigneeId" hint="このサークルや近くに行く人から順に並べています">
      {candidates.map(({ userId, name, reason }) => (
        <NativeSelectOption key={userId} value={userId}>
          {name}({REASON_LABELS[reason]})
        </NativeSelectOption>
      ))}
    </SelectField>
  );
}

export function FallbackField({ defaultValue }: { defaultValue?: ErrandTerms["fallback"] }) {
  return (
    <SelectField label="売り切れていたら" name="fallback" defaultValue={defaultValue}>
      {ERRAND_FALLBACKS.map((fallback) => (
        <NativeSelectOption key={fallback} value={fallback}>
          {FALLBACK_LABELS[fallback]}
        </NativeSelectOption>
      ))}
    </SelectField>
  );
}

/** 頼める人がいないときの案内。 */
export function NoCandidates({ event, date }: { event: EventDetail; date: string }) {
  return (
    <>
      <p>
        {event.inGroup
          ? `${formatDate(date)} に参加するメンバーがいません。`
          : "お使いは、グループのメンバーに頼めます。先に、このイベントをグループに共有してください。"}
      </p>
      <Link href="/" className={cn(buttonVariants({ variant: "outline" }))}>
        グループの一覧へ
      </Link>
    </>
  );
}

/**
 * 数量と上限の入力欄。上限が予定の金額のままなら、数量を変えたときに合わせて変える。
 * suffix は、1つのフォームにいくつも置くときに、名前を分けるもの。
 */
export function AmountFields({
  item,
  qty,
  maxPrice,
  suffix = "",
}: Pick<ErrandTerms, "qty" | "maxPrice"> & { item: Pick<Buying["item"], "price">; suffix?: string }) {
  const [qtyText, setQtyText] = useState(String(qty));
  const [maxText, setMaxText] = useState(maxPrice?.toString() ?? "");
  const [lastQty, setLastQty] = useState(qty);
  const changeQty = (text: string) => {
    setQtyText(text);
    const next = parseQty(text);
    if (next === undefined) return;
    setLastQty(next);
    if (item.price !== null && maxText === String(item.price * lastQty)) setMaxText(String(item.price * next));
  };
  return (
    <>
      <TextField
        label="数量"
        name={`qty${suffix}`}
        value={qtyText}
        onChange={(change) => changeQty(change.target.value)}
        inputMode="numeric"
      />
      <TextField
        label="上限(合計・円)"
        name={`maxPrice${suffix}`}
        value={maxText}
        onChange={(change) => setMaxText(change.target.value)}
        inputMode="numeric"
        placeholder="なし"
      />
    </>
  );
}

/** 入力された数量と上限。読めなければ、画面に出す文を返す。 */
export function readAmounts(form: FormData, suffix = ""): Pick<ErrandTerms, "qty" | "maxPrice"> | string {
  const qty = parseQty(String(form.get(`qty${suffix}`)));
  if (qty === undefined) return `数量は、1から${QTY_MAX}までの数字で入力してください`;
  const maxPrice = parseYen(String(form.get(`maxPrice${suffix}`)));
  if (maxPrice === undefined) return `上限は、${formatYen(BUDGET_MAX)}までの数字で入力してください`;
  return { qty, maxPrice };
}
