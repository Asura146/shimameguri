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

/** 自分が買いに行くことになっているもの。 */
export const isAccepted = ({ requestStatus }: Pick<Errand, "requestStatus">) => requestStatus === "accepted";
