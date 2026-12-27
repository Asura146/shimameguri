import { VISIT_ORDER_MAX, X_HANDLE } from "@/server/circle-rules";

/** 「@id」やプロフィールの URL から X の ID を取り出す。空なら ""、読めなければ undefined。 */
export function parseXHandle(text: string): string | undefined {
  const handle = text
    .normalize("NFKC")
    .trim()
    .replace(/^(https?:\/\/)?((www|mobile)\.)?(x|twitter)\.com\//i, "")
    .replace(/^@/, "")
    .replace(/[/?#].*$/, "");
  return handle === "" && text.trim() === "" ? "" : X_HANDLE.test(handle) ? handle : undefined;
}

/** 巡回順。空なら null、1以上の数字でなければ undefined。 */
export function parseVisitOrder(text: string): number | null | undefined {
  const digits = text.normalize("NFKC").trim();
  if (digits === "") return null;
  const order = /^\d+$/.test(digits) ? Number(digits) : 0;
  return order >= 1 && order <= VISIT_ORDER_MAX ? order : undefined;
}
