import { expect, test } from "vitest";
import { formatDate, formatDates, formatYen, nextDate, parseYen, today } from "./format";

test("日付に曜日を付ける", () => {
  expect(formatDate("2026-12-30")).toBe("12/30(水)");
  expect(formatDates(["2026-12-30", "2026-12-31"])).toBe("2026年 12/30(水)、12/31(木)");
});

test("次の日は、月や年をまたいでも合う", () => {
  expect(nextDate("2026-12-31")).toBe("2027-01-01");
  expect(nextDate("2028-02-28")).toBe("2028-02-29");
});

test("今日は、世界標準時ではなく端末の時刻で決める", () => {
  expect(today(new Date(2026, 0, 5, 0, 30))).toBe("2026-01-05");
  expect(today(new Date(2026, 0, 5, 23, 30))).toBe("2026-01-05");
});

test.each([
  ["", null],
  ["  ", null],
  ["0", 0],
  ["50000", 50000],
  ["50,000円", 50000],
  ["¥５０，０００", 50000],
  ["5万", undefined],
  ["-100", undefined],
  ["100.5", undefined],
  ["円", undefined],
  ["100000000", undefined],
])("金額 %j は %j と読む", (text, amount) => {
  expect(parseYen(text)).toBe(amount);
});

test("予算を決めていないことと、0円を見分ける", () => {
  expect([formatYen(null), formatYen(0), formatYen(50000)]).toEqual(["未設定", "0円", "50,000円"]);
});
