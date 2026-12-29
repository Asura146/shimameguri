import { normalizeName } from "@/lib/normalize-name";
import { compareSpaces, formatSpace } from "@/lib/parser/space";
import type { GroupEntry } from "./api";

type Entry = Pick<GroupEntry, "userId" | "exhibitId" | "date" | "spaceRaw" | "space"> & {
  circle: Pick<GroupEntry["circle"], "name">;
};
/** 同じ日の同じサークル。entries には、登録した人ごとの内容が入る。 */
export type Spot<T extends Entry> = Pick<T, "date" | "spaceRaw" | "space"> & { name: string; entries: T[] };

/**
 * それぞれが別々に登録したものを、日とサークルごとにまとめ、開催日・ホール・ブロックの順に並べる。
 * スペースか名前のどちらかが同じなら、同じサークルとみなす。名前の書き方や、スペースの入力があるかは人によって違うため。
 */
export function mergeEntries<T extends Entry>(entries: T[], hallLabels: string[]): Spot<T>[] {
  const spots: Spot<T>[] = [];
  const known = new Map<string, Spot<T>>();
  // スペースの分かるものを先に見て、まとめた見出しにスペースが出るようにする。
  for (const entry of entries.toSorted((a, b) => Number(!a.space) - Number(!b.space))) {
    const { date, spaceRaw, space, circle } = entry;
    const keys = [`${date}/名前/${normalizeName(circle.name)}`, ...(space ? [`${date}/場所/${formatSpace(space)}`] : [])];
    let spot = keys.map((key) => known.get(key)).find(Boolean);
    if (spot) spot.entries.push(entry);
    else {
      spot = { date, spaceRaw, space, name: circle.name, entries: [entry] };
      spots.push(spot);
    }
    for (const key of keys) if (!known.has(key)) known.set(key, spot);
  }
  const bySpace = compareSpaces(hallLabels);
  return spots.toSorted((a, b) => a.date.localeCompare(b.date) || bySpace(a, b) || a.name.localeCompare(b.name, "ja"));
}
