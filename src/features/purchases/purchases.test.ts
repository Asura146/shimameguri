import { describe, expect, test } from "vitest";
import type { Purchase } from "./api";
import { parseQty } from "./parse-qty";
import { plannedAmount, priorityRanks, summarize } from "./summary";

const purchase = (
  status: Purchase["status"],
  price: number | null,
  qty = 1,
  paidAmount: number | null = null,
  exhibitId = "1日目の配置",
  priority: Purchase["priority"] = "want",
) => ({ status, qty, paidAmount, priority, item: { price, exhibitId } });

describe("集計", () => {
  test("予定は価格×数量で、購入済も含める。支払済は実際に払った額で数える", () => {
    const rows = [purchase("planned", 500, 2), purchase("bought", 1000, 1, 800), purchase("bought", 0, 1, 0)];
    expect(summarize(rows)).toEqual({ planned: 2000, unpriced: 0, paid: 800, unknownPaid: 0, impulse: 0 });
  });

  test("売切と断念は、どちらの金額にも件数にも入れない", () => {
    const rows = [purchase("sold_out", 500), purchase("given_up", null), purchase("planned", 300)];
    expect(summarize(rows)).toEqual({ planned: 300, unpriced: 0, paid: 0, unknownPaid: 0, impulse: 0 });
  });

  test("価格や支払額が分からないものは、0円とせず件数で数える", () => {
    const rows = [purchase("planned", null, 3), purchase("bought", null), purchase("bought", null, 1, 700)];
    expect(summarize(rows)).toEqual({ planned: 0, unpriced: 3, paid: 700, unknownPaid: 1, impulse: 0 });
    expect(plannedAmount(rows[0])).toBeNull();
  });

  test("突発購入は、払った額を予定と支払済の両方に入れる", () => {
    const rows = [purchase("planned", 500), purchase("bought", 1000, 1, 800)];
    expect(summarize(rows, [{ amount: 300 }, { amount: 0 }])).toEqual({
      planned: 1800,
      unpriced: 0,
      paid: 1100,
      unknownPaid: 0,
      impulse: 300,
    });
  });

  test("何も無ければ0になる", () => {
    expect(summarize([])).toEqual({ planned: 0, unpriced: 0, paid: 0, unknownPaid: 0, impulse: 0 });
  });
});

test("配置の優先度は、まだ買っていないもののうち一番高いもの", () => {
  const ranks = priorityRanks([
    purchase("planned", 500, 1, null, "A", "maybe"),
    purchase("planned", 500, 1, null, "A", "want"),
    purchase("bought", 500, 1, 500, "A", "must"),
    purchase("sold_out", 500, 1, null, "B", "must"),
  ]);
  expect([...ranks]).toEqual([["A", 1]]);
});

test.each([["1", 1], [" ２ ", 2], ["99", 99], ["100", undefined], ["0", undefined], ["", undefined], ["1.5", undefined]])(
  "数量 %j は %j と読む",
  (text, qty) => {
    expect(parseQty(text)).toBe(qty);
  },
);
