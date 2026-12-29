import { expect, test } from "vitest";
import { groupErrands, mixBySpace } from "./errand-cards";

const at = (block: string, number: number) => ({ spaceRaw: "", space: { hall: "東", block, number, side: "a" } });
const errand = (id: string, changes: object = {}) => ({
  id,
  status: "planned" as const,
  requestStatus: "accepted" as const,
  date: "2026-12-30",
  item: { exhibitId: "頼まれた配置" },
  ...at("イ", 1),
  ...changes,
});

test("承諾した未購入のお使いを配置ごとにまとめ、記録したばかりのものは残す", () => {
  const errands = [
    errand("a"),
    errand("b"),
    errand("返事待ち", { requestStatus: "pending" }),
    errand("購入済", { status: "bought" }),
    errand("いま記録", { status: "bought", item: { exhibitId: "別の配置" } }),
  ];
  const cards = groupErrands(errands, new Set(["いま記録"]));
  expect(cards.map((card) => card.errands.map(({ id }) => id))).toEqual([["a", "b"], ["いま記録"]]);
});

test("自分の買い物とお使いを、スペース順に混ぜる", () => {
  const own = [{ exhibit: at("ア", 1) }, { exhibit: at("ウ", 1) }];
  const mixed = mixBySpace(own, groupErrands([errand("a")], new Set()), ["東"]);
  expect(mixed.map((card) => ("place" in card ? "お使い" : card.exhibit.space.block))).toEqual(["ア", "お使い", "ウ"]);
});
