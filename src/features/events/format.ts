import { BUDGET_MAX } from "@/server/event-rules";

const pad = (n: number) => String(n).padStart(2, "0");

/** この端末での今日の日付(2026-12-30 の形)。 */
export const today = (now = new Date()) => `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;

export function nextDate(date: string): string {
  const next = new Date(`${date}T00:00:00Z`);
  next.setUTCDate(next.getUTCDate() + 1);
  return next.toISOString().slice(0, 10);
}

/** 12/30(水) */
export function formatDate(date: string): string {
  const [, month, day] = date.split("-").map(Number);
  return `${month}/${day}(${"日月火水木金土"[new Date(`${date}T00:00:00Z`).getUTCDay()]})`;
}

/** 2026年 12/30(水)、12/31(木) */
export const formatDates = (dates: string[]) =>
  dates.length === 0 ? "" : `${dates[0].slice(0, 4)}年 ${dates.map(formatDate).join("、")}`;

export const formatYen = (amount: number | null) => (amount === null ? "未設定" : `${amount.toLocaleString("ja-JP")}円`);

/** 入力された金額を読む。空なら null、金額として読めなければ undefined。 */
export function parseYen(text: string): number | null | undefined {
  const digits = text.normalize("NFKC").replace(/[\s,、¥\\円]/g, "");
  if (digits === "") return text.trim() === "" ? null : undefined;
  if (!/^\d+$/.test(digits)) return undefined;
  const amount = Number(digits);
  return amount <= BUDGET_MAX ? amount : undefined;
}
