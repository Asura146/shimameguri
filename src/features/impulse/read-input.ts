import { formatYen, parseYen } from "@/features/events/format";
import { BUDGET_MAX } from "@/server/event-rules";

/** 登録と編集で同じ入力欄を読む。直してほしいことがあれば、画面に出す文を返す。 */
export function readImpulseInput(form: FormData): { place: string; amount: number } | string {
  const place = String(form.get("place")).trim();
  if (!place) return "サークル名かスペース番号を入力してください";
  const amount = parseYen(String(form.get("amount")));
  if (amount === null) return "金額を入力してください";
  if (amount === undefined) return `金額は、${formatYen(BUDGET_MAX)}までの数字で入力してください`;
  return { place, amount };
}
