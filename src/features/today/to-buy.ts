import type { Purchase } from "@/features/purchases/api";

type Row = Pick<Purchase, "id" | "status"> & { item: Pick<Purchase["item"], "exhibitId"> };

/**
 * 当日リストに出す購入を、配置ごとにまとめる。exhibits の順のまま、買う物の無い配置は除く。
 * kept は、この画面で記録したばかりの購入。押した直後に行が消えると、次の行を誤って押しやすいので残す。
 */
export function groupToBuy<E extends { id: string }, P extends Row>(exhibits: E[], purchases: P[], kept: ReadonlySet<string>) {
  const shown = purchases.filter(({ id, status }) => status === "planned" || kept.has(id));
  return exhibits
    .map((exhibit) => ({ exhibit, rows: shown.filter(({ item }) => item.exhibitId === exhibit.id) }))
    .filter(({ rows }) => rows.length > 0);
}
