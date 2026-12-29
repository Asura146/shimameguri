import { describe, expect, test } from "vitest";
import type { VenueMap } from "./api";
import { pageScale } from "./page-size";
import { askedLook, pinLooks } from "./pin-look";
import { applyPinChanges, mapsInDay, pagesOf } from "./shown-maps";
import { spotsInDay, spotsOf } from "./spots";

const pin = (exhibitId: string, x = 0.5) => ({ exhibitId, x, y: 0.5 });
const map = (id: string, dayId: string | null = null, pins = [pin("ex1")]): VenueMap => ({
  id,
  name: id,
  dayId,
  pageCount: 1,
  pages: [{ imageId: `${id}-1`, pageNo: 1, width: 100, height: 50, pins }],
});

describe("ピンの変更", () => {
  const change = (exhibitId: string, x: number | null, changedAt = 10) => ({
    pageId: "a-1",
    exhibitId,
    at: x === null ? null : { x, y: 0.5 },
    changedAt,
  });
  const pinsOf = (changes: ReturnType<typeof change>[], readAt = 5) =>
    pagesOf(applyPinChanges([map("a"), map("b")], changes, readAt)).map(({ pins }) => pins);

  test("置く・動かす・外すを、そのページだけに重ねる", () => {
    expect(pinsOf([change("ex2", 0.1)])).toEqual([[pin("ex1"), pin("ex2", 0.1)], [pin("ex1")]]);
    expect(pinsOf([change("ex1", 0.1), change("ex1", 0.2)])).toEqual([[pin("ex1", 0.2)], [pin("ex1")]]);
    expect(pinsOf([change("ex1", null)])).toEqual([[], [pin("ex1")]]);
  });

  test("変更のあとに読み直した内容には重ねない", () => {
    expect(pinsOf([change("ex1", 0.1)], 11)).toEqual([[pin("ex1")], [pin("ex1")]]);
  });
});

test("選んだ日のマップと、全日共通のマップを出す", () => {
  const maps = [map("all"), map("first", "d1"), map("second", "d2")];
  const ids = (dayId: string | null) => mapsInDay(maps, dayId).map(({ id }) => id);
  expect(ids("d1")).toEqual(["all", "first"]);
  expect(ids(null)).toEqual(["all", "first", "second"]);
});

test("ピンの色は、まだ買っていないものを優先して決める", () => {
  const row = (exhibitId: string, status: "planned" | "bought" | "sold_out" | "given_up", priority: "must" | "want" | "maybe" = "want") => ({
    status,
    priority,
    item: { exhibitId },
  });
  const rows = [
    row("left", "bought", "must"),
    row("left", "planned", "maybe"),
    row("done", "bought"),
    row("done", "sold_out"),
    row("missed", "sold_out"),
    row("missed", "given_up"),
    row("must", "planned", "want"),
    row("must", "planned", "must"),
  ];
  const status = pinLooks(rows, "status");
  expect(["left", "done", "missed", "none"].map((id) => status(id).label)).toEqual(["未購入あり", "購入済", "売切・断念", "頒布物なし"]);
  // お使いを承諾した人がいるものは、自分で買いに行くものと見分ける。
  const asked = { ...row("asked", "planned", "must"), errand: { requestStatus: "accepted" as const } };
  expect(pinLooks([asked], "status")("asked").label).toBe("お使い中");
  expect(pinLooks([asked, row("asked", "planned")], "status")("asked").label).toBe("未購入あり");
  expect(pinLooks([asked], "priority")("asked").label).toBe("未購入なし");
  const priority = pinLooks(rows, "priority");
  expect(["must", "left", "done", "none"].map((id) => priority(id).label)).toEqual(["絶対", "余裕があれば", "未購入なし", "未購入なし"]);
});

test("頼まれたお使いのピンは四角にし、未購入のものは印も変える", () => {
  const look = (status: "planned" | "bought", colorBy: "status" | "priority" = "status") =>
    askedLook(pinLooks([{ status, priority: "must", item: { exhibitId: "ex" } }], colorBy)("ex"));
  expect(look("planned")).toMatchObject({ mark: "頼", square: true });
  expect(look("bought")).toMatchObject({ mark: "✓", square: true });
  expect(look("planned", "priority")).toMatchObject({ mark: "◎", square: true });
});

test.each([
  ["A4 の横", 842, 595],
  ["正方形", 600, 600],
  ["とても大きい紙", 9000, 3000],
])("%sのページは、iPhone の Canvas で描ける大きさにする", (_label, width, height) => {
  const scale = pageScale(width, height);
  expect(Math.max(width, height) * scale).toBeLessThanOrEqual(4096.001);
  expect(Math.max(width, height) * scale).toBeGreaterThan(3900);
  expect(width * height * scale ** 2).toBeLessThanOrEqual(16_000_001);
});

describe("ピンを置けるもの", () => {
  const days = [
    { id: "d1", date: "2026-12-30" },
    { id: "d2", date: "2026-12-31" },
  ];
  const space = (number: number) => ({ hall: "東", block: "ア", number, side: "a" as const });
  const errand = (exhibitId: string, date: string, number: number, requestStatus = "accepted") => ({
    requestStatus,
    date,
    spaceRaw: "",
    space: space(number),
    circleName: exhibitId,
    requester: { id: "u1", name: "あお" },
    item: { exhibitId },
  });
  const spots = spotsOf({
    event: { days, template: { hallLabels: ["東"] } },
    exhibits: [{ id: "own", dayId: "d1", date: days[0].date, spaceRaw: "", space: space(5), circle: { id: "c1", name: "自分", authors: [] } }],
    errands: [
      errand("late", days[0].date, 9),
      errand("early", days[0].date, 1),
      errand("early", days[0].date, 1),
      errand("waiting", days[0].date, 2, "pending"),
      errand("second", days[1].date, 1),
      errand("other", "2027-01-01", 1),
    ],
  } as unknown as Parameters<typeof spotsOf>[0]);
  const ids = (dayId: string | null, mapDayId: string | null) => spotsInDay(spots, dayId, mapDayId).map(({ id }) => id);

  test("承諾したお使いを配置ごとに1つにまとめ、自分のサークルと日付・スペース順に混ぜる", () => {
    expect(spots.map(({ id, dayId, circleId, requester }) => [id, dayId, circleId, requester])).toEqual([
      ["early", "d1", null, "あお"],
      ["own", "d1", "c1", null],
      ["late", "d1", null, "あお"],
      ["second", "d2", null, "あお"],
      ["other", null, null, "あお"],
    ]);
  });

  test("自分のイベントに無い日のお使いは、どの日にも出すが、開催日ごとのマップには置けない", () => {
    expect(ids(null, null)).toEqual(["early", "own", "late", "second", "other"]);
    expect(ids("d2", null)).toEqual(["second", "other"]);
    expect(ids("d2", "d2")).toEqual(["second"]);
    expect(ids(null, "d1")).toEqual(["early", "own", "late"]);
  });
});
