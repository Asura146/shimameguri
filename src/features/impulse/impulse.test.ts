import { expect, test } from "vitest";
import { impulsesInDay } from "./in-day";
import { readImpulseInput } from "./read-input";

const read = (place: string, amount: string) => {
  const form = new FormData();
  form.set("place", place);
  form.set("amount", amount);
  return readImpulseInput(form);
};

test("サークル名かスペース番号と金額を読み、どちらかが無ければ直してもらう", () => {
  expect(read(" 東ア-01a ", "1,500円")).toEqual({ place: "東ア-01a", amount: 1500 });
  expect(read("しま屋", "0")).toEqual({ place: "しま屋", amount: 0 });
  expect(read(" ", "500")).toContain("サークル名");
  expect(read("しま屋", "")).toContain("金額");
  expect(read("しま屋", "五百")).toContain("数字");
});

test("選んだ日のものだけを出し、日の無いものは、全日程か1日だけのイベントで出す", () => {
  const rows = [{ dayId: "d1" }, { dayId: "d2" }, { dayId: null }];
  const days = [{ id: "d1" }, { id: "d2" }];
  expect(impulsesInDay(rows, days, null)).toEqual(rows);
  expect(impulsesInDay(rows, days, days[0])).toEqual([{ dayId: "d1" }]);
  expect(impulsesInDay(rows, [days[0]], days[0])).toEqual([{ dayId: "d1" }, { dayId: null }]);
});
