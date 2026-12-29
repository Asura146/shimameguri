import type { Purchase } from "@/features/purchases/api";
import { PRIORITY_LABELS } from "@/features/purchases/labels";
import { isMine, priorityRanks } from "@/features/purchases/summary";
import { PRIORITIES } from "@/server/item-rules";

/** ピンの見た目。色だけに頼らず見分けられるよう、印も付ける。 */
export type PinLook = { label: string; mark: string; className: string; /** 頼まれたお使い。丸ではなく四角にする。 */ square?: boolean };

/** ピンの色分け。担当者での色分けは、担当者を選べるようになってから足す。 */
export const COLOR_BY = { status: "購入状況", priority: "優先度" } as const;
export type ColorBy = keyof typeof COLOR_BY;

const NOTHING: PinLook = { label: "頒布物なし", mark: "", className: "bg-white text-foreground" };
const STATUS_LOOKS = {
  left: { label: "未購入あり", mark: "!", className: "bg-red-700 text-white" },
  errand: { label: "お使い中", mark: "→", className: "bg-blue-700 text-white" },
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
  status: [STATUS_LOOKS.left, STATUS_LOOKS.errand, STATUS_LOOKS.bought, STATUS_LOOKS.missed, NOTHING],
  priority: [...PRIORITY_LOOKS, NOT_LEFT],
};

/** 頼まれたお使いで、まだ買っていないもの。 */
const ASKED: PinLook = { label: "頼まれた物が未購入", mark: "頼", className: "bg-purple-700 text-white", square: true };
/** 頼まれたお使いがあるときに、色の説明に足すもの。 */
export const ASKED_LOOKS: Record<ColorBy, PinLook> = {
  status: ASKED,
  priority: { label: "四角は頼まれたお使い", mark: "", className: "bg-white text-foreground", square: true },
};

/** 頼まれたお使いの見た目。自分の買い物と見分けられるよう四角にし、未購入のものは印と色も変える。 */
export const askedLook = (look: PinLook): PinLook => (look === STATUS_LOOKS.left ? ASKED : { ...look, square: true });

type Row = Pick<Purchase, "status" | "priority"> & Parameters<typeof isMine>[0] & { item: Pick<Purchase["item"], "exhibitId"> };

/** 配置ごとの見た目を決める関数を作る。優先度は、まだ買っていないもののうち一番高いものを使う。 */
export function pinLooks(purchases: Row[], colorBy: ColorBy): (exhibitId: string) => PinLook {
  if (colorBy === "priority") {
    const ranks = priorityRanks(purchases.filter(isMine));
    return (exhibitId) => PRIORITY_LOOKS[ranks.get(exhibitId) ?? -1] ?? NOT_LEFT;
  }
  return (exhibitId) => {
    const rows = purchases.filter(({ item }) => item.exhibitId === exhibitId);
    if (rows.length === 0) return NOTHING;
    const left = rows.filter(({ status }) => status === "planned");
    if (left.length > 0) return left.some(isMine) ? STATUS_LOOKS.left : STATUS_LOOKS.errand;
    const statuses = rows.map(({ status }) => status);
    return statuses.includes("bought") ? STATUS_LOOKS.bought : STATUS_LOOKS.missed;
  };
}
