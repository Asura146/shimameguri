import type { MapPage, Position, VenueMap } from "./api";

/** ピンを置いたり外したりした結果。サーバから読み直すまでの間、画面に重ねる。null は外したこと。 */
export type PinChange = { pageId: string; exhibitId: string; at: Position | null; changedAt: number };

/** いま変えたものとして記録する。 */
export const pinChange = (change: Omit<PinChange, "changedAt">): PinChange => ({ ...change, changedAt: Date.now() });

/** 変更より前に読み始めた内容にだけ、変更を重ねる。readAt は読み始めた時刻。 */
export function applyPinChanges(maps: VenueMap[], changes: PinChange[], readAt: number): VenueMap[] {
  const newer = changes.filter(({ changedAt }) => changedAt >= readAt);
  if (newer.length === 0) return maps;
  return maps.map((map) => ({
    ...map,
    pages: map.pages.map((page) => {
      let { pins } = page;
      for (const { pageId, exhibitId, at } of newer) {
        if (pageId !== page.imageId) continue;
        pins = pins.filter((pin) => pin.exhibitId !== exhibitId);
        if (at) pins = [...pins, { exhibitId, ...at }];
      }
      return { ...page, pins };
    }),
  }));
}

/** 選んだ開催日のマップ。全日共通のものは、いつも出す。dayId が null なら全日程。 */
export const mapsInDay = <M extends { dayId: string | null }>(maps: M[], dayId: string | null) =>
  maps.filter((map) => dayId === null || map.dayId === null || map.dayId === dayId);

/** マップを1ページずつに分ける。 */
export const pagesOf = (maps: VenueMap[]): (MapPage & { map: VenueMap })[] =>
  maps.flatMap((map) => map.pages.map((page) => ({ ...page, map })));
