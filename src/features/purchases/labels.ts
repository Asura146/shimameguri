import { formatYen } from "@/features/events/format";
import type { ITEM_KINDS, PRIORITIES, PURCHASE_STATUSES } from "@/server/item-rules";

export const KIND_LABELS: Record<(typeof ITEM_KINDS)[number], string> = {
  new: "新刊",
  old: "既刊",
  goods: "グッズ",
  set: "セット",
};

export const PRIORITY_LABELS: Record<(typeof PRIORITIES)[number], string> = {
  must: "絶対",
  want: "できれば",
  maybe: "余裕があれば",
};

export const STATUS_LABELS: Record<(typeof PURCHASE_STATUSES)[number], string> = {
  planned: "未購入",
  bought: "購入済",
  sold_out: "売切",
  given_up: "断念",
};

/** 記録を見るだけのところに出す文。購入済(支払額 500円) */
export const statusText = ({
  status,
  paidAmount,
}: {
  status: (typeof PURCHASE_STATUSES)[number];
  paidAmount: number | null;
}) => STATUS_LABELS[status] + (status === "bought" ? `(支払額 ${paidAmount === null ? "未入力" : formatYen(paidAmount)})` : "");
