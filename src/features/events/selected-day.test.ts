import { expect, test } from "vitest";
import { resolveDay } from "./selected-day";

const first = { id: "1", date: "2026-12-30", budget: null, label: "1日目" };
const second = { id: "2", date: "2026-12-31", budget: null, label: "2日目" };

test("覚えた日を選ぶ。選んでいないか、その日が消されていれば全日程にする", () => {
  expect(resolveDay([first, second], "2")).toBe(second);
  expect(resolveDay([first, second], null)).toBeNull();
  expect(resolveDay([first, second], "消えた日")).toBeNull();
});

test("1日だけのイベントは、いつもその日にする", () => {
  expect(resolveDay([first], null)).toBe(first);
});
