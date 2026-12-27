import { QTY_MAX } from "@/server/item-rules";

/** 数量。1以上の数字でなければ undefined。 */
export function parseQty(text: string): number | undefined {
  const digits = text.normalize("NFKC").trim();
  const qty = /^\d+$/.test(digits) ? Number(digits) : 0;
  return qty >= 1 && qty <= QTY_MAX ? qty : undefined;
}
