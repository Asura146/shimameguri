import { expect, test } from "vitest";
import type { VenueMap } from "@/features/maps/api";
import { missingIn } from "./missing";

const map = (dayId: string | null, exhibitIds: string[]): VenueMap => ({
  id: `map-${dayId}`,
  name: "会場",
  dayId,
  pageCount: 1,
  pages: [{ imageId: `page-${dayId}`, pageNo: 1, width: 100, height: 50, pins: exhibitIds.map((exhibitId) => ({ exhibitId, x: 0.5, y: 0.5 })) }],
});
const purchases = [{ item: { exhibitId: "A" } }];
const missing = (id: string, dayId: string, maps: VenueMap[]) => missingIn({ purchases, maps })({ id, dayId });

test("頒布物とピンのうち、登録していないものを挙げる", () => {
  const maps = [map(null, ["A", "B"])];
  expect(missing("A", "d1", maps)).toEqual([]);
  expect(missing("B", "d1", maps)).toEqual(["頒布物"]);
  expect(missing("A", "d1", [map(null, [])])).toEqual(["ピン"]);
  expect(missing("C", "d1", maps)).toEqual(["頒布物", "ピン"]);
});

test("その日に使うマップが無ければ、ピンは挙げない", () => {
  expect(missing("A", "d1", [])).toEqual([]);
  expect(missing("A", "d1", [map("d2", [])])).toEqual([]);
  expect(missing("A", "d2", [map("d2", [])])).toEqual(["ピン"]);
});

test("使うマップのどれか1つに置いてあれば、ピンは登録済みとする", () => {
  expect(missing("A", "d1", [map(null, []), map("d1", ["A"])])).toEqual([]);
});
