import { isAccepted } from "@/features/errands/in-day";
import type { Errand } from "@/features/errands/api";
import { compareSpaces, type Placed } from "@/lib/parser/space";

type Row = Pick<Errand, "id" | "status" | "requestStatus" | "date" | "spaceRaw" | "space"> & { item: Pick<Errand["item"], "exhibitId"> };

/** 当日リストに出すお使いを、依頼者の配置ごとにまとめる。kept の意味は groupToBuy と同じ。 */
export function groupErrands<E extends Row>(errands: E[], kept: ReadonlySet<string>) {
  const shown = errands.filter((errand) => isAccepted(errand) && (errand.status === "planned" || kept.has(errand.id)));
  return [...Map.groupBy(shown, ({ item }) => item.exhibitId).values()].map((rows) => ({ place: rows[0], errands: rows }));
}

/** 自分の買い物とお使いを、回る順に混ぜて並べる。own は、もうスペース順に並んでいるもの。 */
export const mixBySpace = <A extends { exhibit: Placed }, B extends { place: Placed }>(own: A[], errands: B[], hallLabels: string[]) => {
  const bySpace = compareSpaces(hallLabels);
  const placeOf = (card: A | B) => ("exhibit" in card ? card.exhibit : card.place);
  return [...own, ...errands].toSorted((a, b) => bySpace(placeOf(a), placeOf(b)));
};
