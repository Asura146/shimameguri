import type { VenueMap } from "@/features/maps/api";
import { mapsInDay, pagesOf } from "@/features/maps/shown-maps";
import type { Purchase } from "@/features/purchases/api";

/**
 * 配置ごとに、まだ登録していないものの名前を返す関数を作る。
 * ピンは、その日に使うマップがあるときだけ数える。マップが無いうちは、置きようがない。
 */
export function missingIn({ purchases, maps }: { purchases: { item: Pick<Purchase["item"], "exhibitId"> }[]; maps: VenueMap[] }) {
  const withItems = new Set(purchases.map(({ item }) => item.exhibitId));
  return ({ id, dayId }: { id: string; dayId: string }): string[] => {
    const pages = pagesOf(mapsInDay(maps, dayId));
    const pinned = pages.some(({ pins }) => pins.some(({ exhibitId }) => exhibitId === id));
    return [!withItems.has(id) && "頒布物", pages.length > 0 && !pinned && "ピン"].filter((name) => name !== false);
  };
}
