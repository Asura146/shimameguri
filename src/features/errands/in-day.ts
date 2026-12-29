import type { EventDay } from "@/features/events/api";
import type { Errand } from "./api";

/**
 * 選んだ開催日のお使い。置く日は日付で合わせる。null は全日程。
 * 頼まれたあとに自分のイベントの開催日を変えて、合う日が無くなったものは、見落とさないようどの日にも出す。
 */
export const errandsInDay = <E extends Pick<Errand, "date">>(
  errands: E[],
  days: Pick<EventDay, "id" | "date">[],
  day: Pick<EventDay, "id" | "date"> | null,
): E[] => errands.filter(({ date }) => !day || date === day.date || !days.some((other) => other.date === date));

const ORDER: Errand["requestStatus"][] = ["pending", "accepted", "cancelled"];

/** 頼まれたお使いを、配置ごとにまとめる。返事待ちのある配置を先に、配置の中でも返事待ちを先にする。 */
export function groupReceived<E extends Pick<Errand, "requestStatus"> & { item: Pick<Errand["item"], "exhibitId"> }>(errands: E[]) {
  const sorted = errands.toSorted((a, b) => ORDER.indexOf(a.requestStatus) - ORDER.indexOf(b.requestStatus));
  // 配置は依頼者ごとに別なので、配置が同じなら依頼者も同じ。
  return [...Map.groupBy(sorted, ({ item }) => item.exhibitId).values()];
}

/** 自分が買いに行くことになっているもの。 */
export const isAccepted = ({ requestStatus }: Pick<Errand, "requestStatus">) => requestStatus === "accepted";

/** 返事をしていないお使いの数。 */
export const countWaiting = (errands: Pick<Errand, "requestStatus">[]) =>
  errands.filter(({ requestStatus }) => requestStatus === "pending").length;
