import { expect, test } from "vitest";
import { resolveRecord } from "./record-rules";

const planned = { status: "planned", paidAmount: null } as const;
const bought = { status: "bought", paidAmount: 500 } as const;
const soldOut = { status: "sold_out", paidAmount: null } as const;

test("まだ記録が無ければ、そのまま保存する", () => {
  expect(resolveRecord({ ...planned, recordedAt: null }, { ...bought, recordedAt: 10, seen: [] })).toEqual({
    ...bought,
    recordedAt: 10,
  });
});

test("届いた順ではなく、記録した順で後のものを残す", () => {
  expect(resolveRecord({ ...bought, recordedAt: 10 }, { ...soldOut, recordedAt: 20, seen: [] })).toEqual({
    ...soldOut,
    recordedAt: 20,
  });
  expect(resolveRecord({ ...bought, recordedAt: 20 }, { ...soldOut, recordedAt: 10, seen: [] })).toBeNull();
});

test("購入済は、それを知らずに記録した未購入では、後から届いても消えない", () => {
  expect(resolveRecord({ ...bought, recordedAt: 10 }, { ...planned, recordedAt: 20, seen: [] })).toBeNull();
  expect(resolveRecord({ ...bought, recordedAt: 10 }, { ...planned, recordedAt: 20, seen: [5] })).toBeNull();
});

test("購入済は、未購入より前に記録したものでも残す", () => {
  expect(resolveRecord({ ...planned, recordedAt: 20 }, { ...bought, recordedAt: 10, seen: [] })).toEqual({
    ...bought,
    recordedAt: 21,
  });
});

test("購入済を見たうえで元に戻したものは、時計が遅れた端末からでも通す", () => {
  expect(resolveRecord({ ...bought, recordedAt: 10 }, { ...planned, recordedAt: 20, seen: [10] })).toEqual({
    ...planned,
    recordedAt: 20,
  });
  expect(resolveRecord({ ...bought, recordedAt: 10 }, { ...planned, recordedAt: 3, seen: [10] })).toEqual({
    ...planned,
    recordedAt: 11,
  });
});

test("同じ記録が2回届いても、変えない", () => {
  expect(resolveRecord({ ...bought, recordedAt: 10 }, { ...bought, recordedAt: 10, seen: [] })).toBeNull();
});
