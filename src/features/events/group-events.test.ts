import { expect, test } from "vitest";
import { groupEvents } from "./group-events";

test("最終日が過ぎたものだけを分け、今日に近い順に並べる", () => {
  const event = (...dates: string[]) => ({ dates });
  const old = event("2025-12-30", "2025-12-31");
  const recent = event("2026-12-29");
  const ongoing = event("2026-12-29", "2026-12-30");
  const next = event("2027-05-03");
  expect(groupEvents([next, old, ongoing, recent], "2026-12-30")).toEqual({
    upcoming: [ongoing, next],
    past: [recent, old],
  });
});
