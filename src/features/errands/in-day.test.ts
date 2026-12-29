import { expect, test } from "vitest";
import { errandsInDay, groupReceived } from "./in-day";

const days = [
  { id: "d1", date: "2026-12-30" },
  { id: "d2", date: "2026-12-31" },
];
const errands = ["2026-12-30", "2026-12-31", "2027-01-01"].map((date) => ({ date }));
const datesOf = (day: (typeof days)[number] | null) => errandsInDay(errands, days, day).map(({ date }) => date);

test("選んだ日のお使いを日付で選び、自分のイベントに無い日のものはいつも出す", () => {
  expect(datesOf(null)).toEqual(["2026-12-30", "2026-12-31", "2027-01-01"]);
  expect(datesOf(days[0])).toEqual(["2026-12-30", "2027-01-01"]);
  expect(datesOf(days[1])).toEqual(["2026-12-31", "2027-01-01"]);
});

test("返事が済んだものも含めて配置ごとにまとめ、返事待ちを先にする", () => {
  const errand = (id: string, requestStatus: "pending" | "accepted", exhibitId: string) => ({ id, requestStatus, item: { exhibitId } });
  const errands = [
    errand("a", "accepted", "x"),
    errand("e", "accepted", "z"),
    errand("b", "pending", "x"),
    errand("c", "pending", "y"),
    errand("d", "pending", "x"),
  ];
  expect(groupReceived(errands).map((group) => group.map(({ id }) => id))).toEqual([["b", "d", "a"], ["c"], ["e"]]);
});
