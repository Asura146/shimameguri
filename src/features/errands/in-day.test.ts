import { expect, test } from "vitest";
import { errandsInDay } from "./in-day";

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
