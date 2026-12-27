import { expect, test } from "vitest";
import type { Purchase } from "@/features/purchases/api";
import { groupToBuy } from "./to-buy";

const row = (id: string, exhibitId: string, status: Purchase["status"]) => ({ id, status, item: { exhibitId } });
const exhibits = [{ id: "東ア01" }, { id: "東ア02" }, { id: "東イ01" }];
const purchases = [
  row("a", "東イ01", "planned"),
  row("b", "東ア01", "planned"),
  row("c", "東ア01", "bought"),
  row("d", "東ア02", "sold_out"),
  row("e", "東ア02", "given_up"),
];
const idsOf = (kept: string[]) =>
  groupToBuy(exhibits, purchases, new Set(kept)).map(({ exhibit, rows }) => [exhibit.id, rows.map(({ id }) => id)]);

test("未購入だけを、配置の順に出す", () => {
  expect(idsOf([])).toEqual([["東ア01", ["b"]], ["東イ01", ["a"]]]);
});

test("記録したばかりのものは、元の場所に残す", () => {
  expect(idsOf(["c", "d"])).toEqual([["東ア01", ["b", "c"]], ["東ア02", ["d"]], ["東イ01", ["a"]]]);
});
