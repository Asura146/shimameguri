import { normalizeSpace, type Space } from "@/lib/parser/space";

type Exhibit = {
  id: string;
  dayId: string | null;
  spaceRaw: string;
  space: Space | null;
  visitOrder: number | null;
  circle: { name: string; authors: { name: string; xHandle: string }[] };
};

export type SortKey = "space" | "visit" | "priority";

const normalizeText = (text: string) => text.normalize("NFKC").toLowerCase();

function matches({ circle, spaceRaw }: Exhibit, word: string) {
  const text = normalizeText(word).replace(/^@/, "");
  const names = [circle.name, ...circle.authors.flatMap(({ name, xHandle }) => [name, xHandle])];
  if (names.some((value) => normalizeText(value).includes(text))) return true;
  // 「東ア01」でも「東ア-01a」が見つかるようにする。
  const space = normalizeSpace(word).toLowerCase();
  return space !== "" && normalizeSpace(spaceRaw).toLowerCase().includes(space);
}

/** 選べるホール。一覧に出てくる順に並べる。 */
export const hallsOf = (exhibits: Exhibit[]) => [...new Set(exhibits.flatMap(({ space }) => space?.hall ?? []))];

/** 絞り込んで並べ替える。exhibits はスペース順に並んでいるもの、ranks は配置ごとの優先度(小さいほど先)を渡す。 */
export function arrange<T extends Exhibit>(
  exhibits: T[],
  {
    dayIds,
    hall,
    search,
    sort,
    ranks,
  }: { dayIds: (string | null)[]; hall: string; search: string; sort: SortKey; ranks: Map<string, number> },
): T[] {
  const words = search.split(/\s+/).filter(Boolean);
  const found = exhibits.filter(
    (exhibit) =>
      dayIds.includes(exhibit.dayId) &&
      (!hall || exhibit.space?.hall === hall) &&
      words.every((word) => matches(exhibit, word)),
  );
  if (sort === "space") return found;
  // 巡回順は日ごとに付けるので、日をまたいでは比べない。順番や優先度の無いものは、その日の最後に置く。
  const order = ({ id, visitOrder }: T) => (sort === "visit" ? visitOrder : ranks.get(id)) ?? Infinity;
  return dayIds.flatMap((dayId) =>
    found
      .filter((exhibit) => exhibit.dayId === dayId)
      .toSorted((a, b) => (order(a) === order(b) ? 0 : order(a) - order(b))),
  );
}
