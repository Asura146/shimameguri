import { describe, expect, test } from "vitest";
import { arrange, hallsOf } from "./arrange";
import { parseVisitOrder, parseXHandle } from "./parse-input";

const exhibit = (name: string, dayId: string, hall: string | null, visitOrder: number | null) => ({
  id: name,
  dayId,
  spaceRaw: hall ? `${hall}ア-01a` : "",
  space: hall ? { hall, block: "ア", number: 1, side: "a" } : null,
  visitOrder,
  circle: {
    name,
    authors: [
      { name: `${name}の作者`, xHandle: `${name}_X` },
      { name: `${name}の相方`, xHandle: `${name}_Y` },
    ],
  },
});
const exhibits = [
  exhibit("A", "1日目", "東", null),
  exhibit("B", "1日目", "西", 2),
  exhibit("C", "1日目", null, 1),
  exhibit("D", "2日目", "東", 1),
];
const ranks = new Map([["C", 0], ["D", 0], ["B", 1]]);
const names = (changes: object) =>
  arrange(exhibits, { dayIds: ["1日目", "2日目"], hall: "", search: "", sort: "space", ranks, ...changes }).map(
    ({ circle }) => circle.name,
  );

describe("一覧の絞り込みと並べ替え", () => {
  test("選んだ日とホールだけにする", () => {
    expect(names({ dayIds: ["1日目"] })).toEqual(["A", "B", "C"]);
    expect(names({ hall: "東" })).toEqual(["A", "D"]);
    expect(hallsOf(exhibits)).toEqual(["東", "西"]);
  });

  test("巡回順は日ごとに並べ、決めていないものを後ろに置く", () => {
    expect(names({ sort: "visit" })).toEqual(["C", "B", "A", "D"]);
  });

  test("優先度順は日ごとに並べ、買うものが無いサークルを後ろに置く", () => {
    expect(names({ sort: "priority" })).toEqual(["C", "B", "A", "D"]);
    expect(names({ sort: "priority", ranks: new Map([["B", 0]]) })).toEqual(["B", "A", "C", "D"]);
  });

  test.each([
    ["ｂの作者", ["B"]],
    ["@d_x", ["D"]],
    ["Cの相方", ["C"]],
    ["@b_y", ["B"]],
    ["東ｱ01", ["A", "D"]],
    ["東 a_x", ["A"]],
    ["-", []],
    ["無い", []],
  ])("「%s」で探す", (search, want) => {
    expect(names({ search })).toEqual(want);
  });
});

test.each([
  ["", ""],
  [" @shima_ko ", "shima_ko"],
  ["https://x.com/shima_ko?s=21", "shima_ko"],
  ["twitter.com/shima_ko/status/1", "shima_ko"],
  ["しま子", undefined],
  ["@", undefined],
  ["https://example.com/shima", undefined],
])("X の ID「%s」を読む", (text, want) => {
  expect(parseXHandle(text)).toBe(want);
});

test.each([["", null], ["１２", 12], ["0", undefined], ["1.5", undefined], ["10000", undefined]])(
  "巡回順「%s」を読む",
  (text, want) => {
    expect(parseVisitOrder(text)).toBe(want);
  },
);
