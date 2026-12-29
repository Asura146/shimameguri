import type { ListedExhibit, LoadedEvent } from "@/features/circles/api";
import type { Errand } from "@/features/errands/api";
import { isAccepted } from "@/features/errands/in-day";
import type { EventDay } from "@/features/events/api";
import { compareSpaces } from "@/lib/parser/space";

/** マップにピンを置けるもの。自分のサークルの配置と、承諾したお使いで行く依頼者の配置。 */
export type Spot = Pick<ListedExhibit, "id" | "date" | "spaceRaw" | "space" | "visitOrder"> & {
  /** 自分のイベントの開催日。お使いの日が自分のイベントに無ければ null。 */
  dayId: string | null;
  circle: Pick<ListedExhibit["circle"], "name" | "authors">;
  /** 自分のサークルの ID。お使いなら null。依頼者のサークルの画面は、開けないことがある。 */
  circleId: string | null;
  /** お使いを頼んだ人の名前。自分のサークルなら null。 */
  requester: string | null;
};

/** お使いを置く、自分のイベントの開催日。日付で合わせる。 */
export const errandDayId = ({ date }: Pick<Errand, "date">, days: Pick<EventDay, "id" | "date">[]) =>
  days.find((day) => day.date === date)?.id ?? null;

/** ピンを置けるものを、日付とスペースの順に並べる。同じ配置のお使いは1つにまとめる。 */
export function spotsOf({ event, exhibits, errands }: Pick<LoadedEvent, "event" | "exhibits" | "errands">): Spot[] {
  const own = exhibits.map((exhibit) => ({ ...exhibit, circleId: exhibit.circle.id, requester: null }));
  const asked = [...Map.groupBy(errands.filter(isAccepted), ({ item }) => item.exhibitId)].map(([id, [errand]]) => ({
    id,
    dayId: errandDayId(errand, event.days),
    date: errand.date,
    spaceRaw: errand.spaceRaw,
    space: errand.space,
    visitOrder: null,
    circle: { name: errand.circleName, authors: [] },
    circleId: null,
    requester: errand.requester.name,
  }));
  const bySpace = compareSpaces(event.template.hallLabels);
  return [...own, ...asked].toSorted((a, b) => a.date.localeCompare(b.date) || bySpace(a, b));
}

/**
 * 選んだ開催日のうち、そのマップに置けるもの。dayId が null なら全日程、mapDayId が null なら全日共通のマップ。
 * 自分のイベントに無い日のお使いは、見落とさないようどの日にも出すが、置けるのは全日共通のマップだけ。
 */
export const spotsInDay = <S extends Pick<Spot, "dayId">>(spots: S[], dayId: string | null, mapDayId: string | null) =>
  spots.filter(
    (spot) => (!dayId || !spot.dayId || spot.dayId === dayId) && (!mapDayId || spot.dayId === mapDayId),
  );
