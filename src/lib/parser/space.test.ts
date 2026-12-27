import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { compareSpaces, formatSpace, parseSpace } from "./space";

// 本番と同じ書式で確かめるため、マイグレーションから取り出す。
const PATTERN = /'コミケ', '([^']+)'/.exec(readFileSync("drizzle/0003_event_templates.sql", "utf8"))![1];

describe("スペース番号を分ける", () => {
  test.each([
    ["東ア-01a", "東", "ア", 1, "a"],
    ["東ア０１ａ", "東", "ア", 1, "a"],
    ["東ｱ-01A", "東", "ア", 1, "a"],
    ["東ア列01a", "東", "ア", 1, "a"],
    ["東ア-01a,b", "東", "ア", 1, "ab"],
    ["東456 ア01a", "東456", "ア", 1, "a"],
    ["西1 【な-06b】", "西1", "な", 6, "b"],
    ["南地区 “ｋ”ブロック－33b", "南", "k", 33, "b"],
    ["南1ホール K-33b", "南1", "K", 33, "b"],
    ["東3-ホ09a", "東3", "ホ", 9, "a"],
  ])("%s", (text, hall, block, number, side) => {
    expect(parseSpace(text, PATTERN)).toEqual({ hall, block, number, side });
  });

  test.each(["", "東ア-1a", "東ア-01", "く27-ab", "西1ホール09b", "2日目 東ア-01a", "未定"])("「%s」は分けない", (text) => {
    expect(parseSpace(text, PATTERN)).toBeNull();
  });

  test("書式の無いテンプレートでは分けない", () => {
    expect(parseSpace("東ア-01a", null)).toBeNull();
  });
});

test("分けたものを読みやすく書く", () => {
  expect(["東ア０１ａ", "東456ア12ab"].map((text) => formatSpace(parseSpace(text, PATTERN)!))).toEqual([
    "東ア-01a",
    "東456 ア-12ab",
  ]);
});

test("ホール・ブロック・番号の順に並べ、分けられないものと空のものは後ろに置く", () => {
  const sorted = ["", "A-10", "南a-01a", "西あ-01a", "東イ-01a", "A-2", "東ア-10a", "東ア-02b", "東ア-02a"]
    .map((spaceRaw) => ({ spaceRaw, space: parseSpace(spaceRaw, PATTERN) }))
    .toSorted(compareSpaces(["東", "西", "南"]));
  expect(sorted.map(({ spaceRaw }) => spaceRaw)).toEqual([
    "東ア-02a", "東ア-02b", "東ア-10a", "東イ-01a", "西あ-01a", "南a-01a", "A-2", "A-10", "",
  ]);
});
