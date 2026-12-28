import { expect, test } from "vitest";
import { mergeEntries } from "./merge";

const space = (block: string, number: number) => ({ hall: "東", block, number, side: "a" });
const entry = (userId: string, name: string, at: ReturnType<typeof space> | null, date = "2026-12-30") => ({
  userId,
  exhibitId: `${userId}-${name}`,
  date,
  spaceRaw: at ? `東${at.block}${at.number}a` : "",
  space: at,
  circle: { name },
});
const summary = (entries: ReturnType<typeof entry>[]) =>
  mergeEntries(entries, ["東", "西"]).map(({ date, name, entries }) => [date.slice(-2), name, entries.map(({ userId }) => userId).join("")]);

test("スペースか名前が同じなら1つにまとめ、スペース順に並べる", () => {
  expect(
    summary([
      entry("a", "後ろの店", space("イ", 2)),
      entry("a", "しま屋", null),
      entry("b", "しま屋(新刊あり)", space("ア", 1)),
      entry("c", "ｼﾏ屋", space("ア", 1)),
      entry("c", "後ろの 店", null),
    ]),
  ).toEqual([
    ["30", "しま屋(新刊あり)", "bc"],
    ["30", "後ろの店", "ac"],
    ["30", "しま屋", "a"],
  ]);
});

test("日が違えば、同じサークルでも分ける", () => {
  expect(summary([entry("a", "しま屋", space("ア", 1), "2026-12-31"), entry("b", "しま屋", space("ア", 1))])).toEqual([
    ["30", "しま屋", "b"],
    ["31", "しま屋", "a"],
  ]);
});
