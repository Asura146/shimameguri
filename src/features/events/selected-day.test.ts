import { expect, test } from "vitest";
import { resolveDay } from "./selected-day";

const first = { id: "1", date: "2026-12-30", budget: null, label: "1日目" };
const second = { id: "2", date: "2026-12-31", budget: null, label: "2日目" };

const days = [first, second];
const before = "2026-12-29";

test("覚えた日を選ぶ。選んでいないか、その日が消されていれば全日程にする", () => {
  expect(resolveDay(days, "2026-12-28/2", before)).toBe(second);
  expect(resolveDay(days, "2026-12-28/", before)).toBeNull();
  expect(resolveDay(days, null, before)).toBeNull();
  expect(resolveDay(days, "2026-12-28/消えた日", before)).toBeNull();
});

test("開催日の当日は、前の日までに選んだ日より当日を優先する", () => {
  expect(resolveDay(days, null, "2026-12-30")).toBe(first);
  expect(resolveDay(days, "2026-12-29/2", "2026-12-30")).toBe(first);
  expect(resolveDay(days, "2026-12-30/1", "2026-12-31")).toBe(second);
});

test("当日のうちに選び直したら、そちらを残す", () => {
  expect(resolveDay(days, "2026-12-30/2", "2026-12-30")).toBe(second);
  expect(resolveDay(days, "2026-12-30/", "2026-12-30")).toBeNull();
});

test("日付を付ける前の版で覚えた日も読める", () => {
  expect(resolveDay(days, "2", before)).toBe(second);
  expect(resolveDay(days, "2", "2026-12-30")).toBe(first);
});

test("1日だけのイベントは、いつもその日にする", () => {
  expect(resolveDay([first], null, before)).toBe(first);
});
