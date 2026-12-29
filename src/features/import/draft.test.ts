import { describe, expect, test } from "vitest";
import type { ListedExhibit } from "@/features/circles/api";
import type { ParsedPost } from "@/lib/parser/post";
import { parseSpace } from "@/lib/parser/space";
import { changesOf, findCircle, groupCircles, nameFrom, placesFrom } from "./draft";

const PATTERN = "^(?<hall>[東西南])(?<hallNumber>[1-8]*)(?<block>[ァ-ヶぁ-ゖA-Za-z])(?<number>\\d{2})(?<side>ab|a|b)$";
const days = ["2026-12-29", "2026-12-30", "2026-12-31"].map((date, i) => ({
  id: `d${i + 1}`,
  date,
  budget: null,
  label: `${i + 1}日目`,
}));
const event = {
  days,
  template: { id: "t", name: "コミケ", spacePattern: PATTERN, hallLabels: ["東", "西", "南"], hasAbSide: true },
};
const exhibit = (circleId: string, dayId: string, spaceRaw: string, name = "しま屋", author = { name: "しま子", xHandle: "shima_ko" }): ListedExhibit => ({
  id: `${circleId}-${dayId}`,
  dayId,
  spaceRaw,
  space: parseSpace(spaceRaw, PATTERN),
  visitOrder: null,
  memo: "",
  menuImageIds: [],
  date: days.find(({ id }) => id === dayId)!.date,
  circle: { id: circleId, name, iconImageId: null, version: 1, authors: [author] },
});
const circles = groupCircles([
  exhibit("a", "d1", "東ア-01a"),
  exhibit("a", "d2", "西あ-12b"),
  exhibit("b", "d1", "東イ-02a", "うみ堂", { name: "うみ", xHandle: "" }),
]);
const shima = circles.find(({ id }) => id === "a")!;

test.each([
  ["しま子@C109 2日目東ア01a", "しま子"],
  ["しま子 ＠冬コミ2日目", "しま子"],
  ["しま子", "しま子"],
  ["@しま子", "@しま子"],
  ["", ""],
])("表示名から名前を取り出す: %s", (authorName, name) => expect(nameFrom(authorName)).toBe(name));

describe("登録済みのサークルを探す", () => {
  test("2日出るサークルは1つにまとめる", () => {
    expect(circles.map(({ id, exhibits }) => [id, exhibits.length])).toEqual(expect.arrayContaining([["a", 2], ["b", 1]]));
  });
  test.each([
    ["X ID は大文字と小文字を区別しない", { xHandle: "Shima_Ko", authorName: "改名した" }, "a"],
    ["X ID が無ければ名前で探す", { xHandle: "umi", authorName: "うみ堂@C109" }, "b"],
    ["著者名でも探す", { xHandle: "", authorName: "しま子" }, "a"],
    ["分からなければ選ばない", { xHandle: "", authorName: "" }, undefined],
    ["違うサークルは選ばない", { xHandle: "yama", authorName: "やま" }, undefined],
  ])("%s", (_, post, id) => expect(findCircle(circles, post)?.id).toBe(id));
});

describe("配置の初めの内容", () => {
  const space = { hall: "東", block: "ア", number: 1, side: "a" };
  const found = (date: string | null, reasons: string[] = [], change = {}) => ({
    date,
    space: { ...space, ...change },
    from: "text" as const,
    reasons,
  });
  const places = (parsed: Partial<ParsedPost>, selected?: string, circle?: typeof shima) =>
    placesFrom({ spaces: [], dates: [], warnings: [], ...parsed }, days, selected, circle).map(({ dayId, spaceRaw }) => [dayId, spaceRaw]);

  test("日ごとに分ける", () => {
    expect(places({ spaces: [found("2026-12-29"), found("2026-12-31")] })).toEqual([["d1", "東ア-01a"], ["d3", "東ア-01a"]]);
  });
  test("日が書かれていなければ、選んでいる日にする。ほかの配置と重なるなら選ばせる", () => {
    expect(places({ spaces: [found(null, ["開催日がない"])] }, "d2")).toEqual([["d2", "東ア-01a"]]);
    expect(places({ spaces: [found(null, ["開催日がない"])] })).toEqual([["", "東ア-01a"]]);
    expect(places({ spaces: [found("2026-12-30"), found(null, ["開催日がない"])] }, "d2")[1][0]).toBe("");
  });
  test("日付が食い違うときは、選んでいる日があっても選ばせる", () => {
    expect(places({ spaces: [found(null, ["日付が食い違う"])] }, "d2")).toEqual([["", "東ア-01a"]]);
  });
  test("1日だけのイベントでは、日付が食い違ってもその日にし、食い違うことは残す", () => {
    // 12/30 だけを登録したイベントに、「2日目」と書かれたポストを取り込んだとき。
    const parsed = { spaces: [found(null, ["日付が食い違う"])], dates: [], warnings: [] };
    expect(placesFrom(parsed, [days[1]], "d2", undefined)).toEqual([
      { dayId: "d2", spaceRaw: "東ア-01a", found: { from: "text", reasons: ["日付が食い違う"] } },
    ]);
  });
  test("欠けたところがあっても、読み取れたところまで入れる", () => {
    expect(places({ spaces: [found("2026-12-29", [], { hall: "西1", block: "" })] })).toEqual([["d1", "西1 01a"]]);
    expect(places({ spaces: [found("2026-12-29", [], { hall: "" })] })).toEqual([["d1", "ア-01a"]]);
  });
  test("場所が無ければ空欄にし、書かれている日か、登録済みの日を選ぶ", () => {
    expect(places({ dates: ["2026-12-30"] }, "d1")).toEqual([["d2", ""]]);
    expect(places({}, "d3", shima)).toEqual([["d1", ""]]);
    expect(places({}, "d2", shima)).toEqual([["d2", ""]]);
    expect(places({}, "d3")).toEqual([["d3", ""]]);
  });
});

test("登録済みのサークルから変わるところだけを並べる", () => {
  const same = { event, circle: shima, prices: [], newTitles: [], imageCount: 0 };
  // 書き方だけの違いと、空のままの欄は変更にしない。
  expect(changesOf({ ...same, places: [{ dayId: "d1", spaceRaw: "東ア０１Ａ" }, { dayId: "d2", spaceRaw: "" }] })).toEqual([]);
  expect(
    changesOf({
      ...same,
      places: [{ dayId: "d1", spaceRaw: "東ア-02b" }, { dayId: "d3", spaceRaw: "" }],
      author: "@shima2",
      prices: [{ title: "新刊", before: 500, after: 1000 }, { title: "既刊", before: null, after: 300 }],
      newTitles: ["グッズ"],
      imageCount: 2,
    }),
  ).toEqual([
    "1日目のスペース: 東ア-01a → 東ア-02b",
    "3日目の配置を追加: スペース未定",
    "著者を追加: @shima2",
    "「新刊」の価格: 500円 → 1,000円",
    "「既刊」の価格: 未設定 → 300円",
    "頒布物を追加: グッズ",
    "お品書きの画像を追加: 2枚",
  ]);
});
