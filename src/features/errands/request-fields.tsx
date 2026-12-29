import Link from "next/link";
import { SelectField } from "@/components/form-parts";
import { buttonVariants } from "@/components/ui/button";
import { NativeSelectOption } from "@/components/ui/native-select";
import type { EventDetail } from "@/features/events/api";
import { formatDate, formatYen, parseYen } from "@/features/events/format";
import { parseQty } from "@/features/purchases/parse-qty";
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
      <Link href="/" className={buttonVariants({ variant: "outline" })}>
        グループの一覧へ
      </Link>
    </>
  );
}

/** 入力された数量と上限。読めなければ、画面に出す文を返す。 */
export function readAmounts(qtyText: string, maxPriceText: string): Pick<ErrandTerms, "qty" | "maxPrice"> | string {
  const qty = parseQty(qtyText);
  if (qty === undefined) return `数量は、1から${QTY_MAX}までの数字で入力してください`;
  const maxPrice = parseYen(maxPriceText);
  if (maxPrice === undefined) return `上限は、${formatYen(BUDGET_MAX)}までの数字で入力してください`;
  return { qty, maxPrice };
}
