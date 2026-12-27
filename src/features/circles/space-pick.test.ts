import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { parseSpace } from "@/lib/parser/space";
import { EMPTY_PICK, pickFrom, textFrom } from "./space-pick";

// 本番と同じ書式で確かめるため、マイグレーションから取り出す。
const PATTERN = /'コミケ', '([^']+)'/.exec(readFileSync("drizzle/0003_event_templates.sql", "utf8"))![1];

test.each(["東ア-01a", "東456 ア-12ab", "南1 k-33b"])("「%s」は、項目に分けて戻しても変わらない", (text) => {
  expect(textFrom(pickFrom(text, PATTERN))).toBe(text);
});

test("途中は、入れたところまでの文字になる", () => {
  expect(textFrom(EMPTY_PICK)).toBe("");
  expect(textFrom({ ...EMPTY_PICK, area: "東", hallNumber: "4" })).toBe("東4");
  expect(textFrom({ ...EMPTY_PICK, area: "東", number: "01" })).toBe("東-01");
  expect(pickFrom("企業 1234", PATTERN)).toEqual(EMPTY_PICK);
});

test("a/b だけが残っていても、何も入れていないとみなす", () => {
  expect(textFrom({ ...EMPTY_PICK, side: "a" })).toBe("");
});

test.each([
  ["ｱ", "1", "東ア-01a"],
  [" ア ", "０１", "東ア-01a"],
  ["k", "33", "東k-33a"],
])("ブロック「%s」と番号「%s」をそろえる", (block, number, want) => {
  expect(textFrom({ area: "東", hallNumber: "", block, number, side: "a" })).toBe(want);
});

test.each([
  ["アイ", "01"],
  ["亜", "01"],
  ["ア", "100"],
  ["ア", "一"],
])("ブロック「%s」と番号「%s」は読み取れない", (block, number) => {
  expect(parseSpace(textFrom({ area: "東", hallNumber: "", block, number, side: "a" }), PATTERN)).toBeNull();
});
