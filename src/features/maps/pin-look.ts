import type { Purchase } from "@/features/purchases/api";
import { PRIORITY_LABELS } from "@/features/purchases/labels";
import { priorityRanks } from "@/features/purchases/summary";
import { PRIORITIES } from "@/server/item-rules";

/** ピンの見た目。色だけに頼らず見分けられるよう、印も付ける。 */
export type PinLook = { label: string; mark: string; className: string };

/** ピンの色分け。担当者での色分けは、担当者を選べるようになってから足す。 */
export const COLOR_BY = { status: "購入状況", priority: "優先度" } as const;
export type ColorBy = keyof typeof COLOR_BY;

const NOTHING: PinLook = { label: "頒布物なし", mark: "", className: "bg-white text-foreground" };
const STATUS_LOOKS = {
  left: { label: "未購入あり", mark: "!", className: "bg-red-700 text-white" },
  bought: { label: "購入済", mark: "✓", className: "bg-green-700 text-white" },
  missed: { label: "売切・断念", mark: "×", className: "bg-neutral-600 text-white" },
} satisfies Record<string, PinLook>;
/** PRIORITIES と同じ順。 */
const PRIORITY_LOOKS: PinLook[] = [
  { label: PRIORITY_LABELS[PRIORITIES[0]], mark: "◎", className: "bg-red-700 text-white" },
  { label: PRIORITY_LABELS[PRIORITIES[1]], mark: "○", className: "bg-blue-700 text-white" },
  { label: PRIORITY_LABELS[PRIORITIES[2]], mark: "△", className: "bg-teal-700 text-white" },
];
const NOT_LEFT: PinLook = { label: "未購入なし", mark: "", className: "bg-neutral-600 text-white" };

/** 色分けの説明に出す順。 */
export const LOOKS: Record<ColorBy, PinLook[]> = {
  status: [STATUS_LOOKS.left, STATUS_LOOKS.bought, STATUS_LOOKS.missed, NOTHING],
  priority: [...PRIORITY_LOOKS, NOT_LEFT],
};

type Row = Pick<Purchase, "status" | "priority"> & { item: Pick<Purchase["item"], "exhibitId"> };

/** 配置ごとの見た目を決める関数を作る。優先度は、まだ買っていないもののうち一番高いものを使う。 */
export function pinLooks(purchases: Row[], colorBy: ColorBy): (exhibitId: string) => PinLook {
  if (colorBy === "priority") {
    const ranks = priorityRanks(purchases);
    return (exhibitId) => PRIORITY_LOOKS[ranks.get(exhibitId) ?? -1] ?? NOT_LEFT;
  }
  return (exhibitId) => {
    const statuses = purchases.filter(({ item }) => item.exhibitId === exhibitId).map(({ status }) => status);
    if (statuses.length === 0) return NOTHING;
    if (statuses.includes("planned")) return STATUS_LOOKS.left;
    return statuses.includes("bought") ? STATUS_LOOKS.bought : STATUS_LOOKS.missed;
  };
}
