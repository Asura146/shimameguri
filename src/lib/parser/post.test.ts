import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { parsePost, type PostEvent } from "./post";
import { formatSpace } from "./space";

// 本番と同じ書式で確かめるため、マイグレーションから取り出す。
const PATTERN = /'コミケ', '([^']+)'/.exec(readFileSync("drizzle/0003_event_templates.sql", "utf8"))![1];
const COMIKE = { spacePattern: PATTERN, hallLabels: ["東", "西", "南"], hasAbSide: true };
const [D1, D2, D3] = ["2026-12-29", "2026-12-30", "2026-12-31"]; // 火・水・木
const C109: PostEvent = { name: "C109", dates: [D1, D2, D3], template: COMIKE };
const ONE_DAY: PostEvent = { ...C109, dates: [D3] };

const spacesOf = (text: string, event = C109, authorName?: string) => parsePost({ text, authorName }, event).spaces;
/** [開催日, 場所] の並び。要確認なら理由も付ける。 */
const brief = (text: string, event = C109, authorName?: string) =>
  spacesOf(text, event, authorName).map(({ date, space, reasons }) => [date, formatSpace(space), ...reasons]);

type Row = [date: string | null, hall: string, block: string, number: number, side: string, sure: boolean];

// 試作/test_space_parser.py と同じ例。
describe("試作と同じ結果になる", () => {
  test.each<[string, Row[]]>([
    ["2日目 東ア-01a", [[D2, "東", "ア", 1, "a", true]]],
    ["2日目 東ア０１ａ", [[D2, "東", "ア", 1, "a", true]]],
    ["2日目 東ｱ-01A", [[D2, "東", "ア", 1, "a", true]]],
    ["2日目 東ア列01a", [[D2, "東", "ア", 1, "a", true]]],
    ["2日目 東ア-01a,b", [[D2, "東", "ア", 1, "ab", true]]],
    ["2日目 東456 ア01a", [[D2, "東456", "ア", 1, "a", true]]],
    ["12/30(水) 西1 【な-06b】", [[D2, "西1", "な", 6, "b", true]]],
    ["2日目 南地区 “ｋ”ブロック－33b (南１ホール)", [[D2, "南1", "k", 33, "b", true]]],
    [
      "1日目「東3-ホ09a」・2日目「東2-テ10b」",
      [
        [D1, "東3", "ホ", 9, "a", true],
        [D2, "東2", "テ", 10, "b", true],
      ],
    ],
    ["2日目 東ア-1a", [[D2, "東", "ア", 1, "a", false]]],
    ["2日目く 27-ab", [[D2, "", "く", 27, "ab", false]]],
    ["2日目 西1ホール09b", [[D2, "西1", "", 9, "b", false]]],
    ["12/30（火） 南1 o-02a", [[null, "南1", "o", 2, "a", false]]],
    ["【C108 2日目 西1 め13a】", [[D2, "西1", "め", 13, "a", false]]],
    ["西へ20人で移動", []],
    ["新刊はA4で32P 500円", []],
    ["東のア 10冊完売", []],
  ])("%s", (text, want) => {
    const got = spacesOf(text).map(({ date, space: s, reasons }) => [
      date, s.hall, s.block, s.number, s.side, !reasons.length,
    ]);
    expect(got).toEqual(want);
  });
});

describe("要確認の理由", () => {
  test.each([
    ["2日目 東ア-1a", ["番号が1桁"]],
    ["2日目 東ア-01", ["a/bがない"]],
    ["2日目く 27-ab", ["地区がない"]],
    ["2日目 西1ホール09b", ["ブロックがない"]],
    ["東ア-01a", ["開催日がない"]],
    ["12/30(火) 東ア-01a", ["日付が食い違う"]],
    ["C108 2日目 東ア-01a", ["別の回(C108)の表記"]],
  ])("%s", (text, reasons) => {
    expect(spacesOf(text).map((found) => found.reasons)).toEqual([reasons]);
  });

  test("a/b の無いテンプレートでは、a/b が無くてもよい", () => {
    const template = { ...COMIKE, hasAbSide: false, spacePattern: PATTERN.replace("(?<side>ab|a|b)", "") };
    expect(brief("2日目 東ア-01", { ...C109, template })).toEqual([[D2, "東ア-01"]]);
    expect(brief("2日目 東ア-01a", { ...C109, template })).toEqual([[D2, "東ア-01a", "このイベントの書式に合わない"]]);
  });
});

describe("開催日の振り分け", () => {
  test.each([
    ["12/31 東ア-01a", D3],
    ["12月31日 東ア-01a", D3],
    ["2026/12/31 東ア-01a", D3],
    ["二日目 東ア-01a", D2],
    ["２日目 東ア-01a", D2],
    ["2日め 東ア-01a", D2],
    ["2️⃣日目 東ア-01a", D2],
    ["❷東ア-01a", D2],
    ["DAY2 東ア-01a", D2],
    ["水曜日 東ア-01a", D2],
    ["(水) 東ア-01a", D2],
    ["C109水東ア01a", D2],
    ["C109 水 東ア01a", D2],
    ["東ア-01a(2日目)", D2],
    ["新刊出ます\n東ア-01a\n2日目です", D2],
    ["予約は12/20まで\n2日目 東ア-01a", D2],
  ])("%s", (text, date) => {
    expect(brief(text)).toEqual([[date, "東ア-01a"]]);
  });

  test.each([
    ["日ごとに書いてあれば、それぞれの日に入れる", "1日目 東ア-01a / 2日目 西あ-12b", D1, D2],
    ["日を後ろに書く形", "東ア-01a(1日目) 西あ-12b(2日目)", D1, D2],
    ["日を後ろに書き、行を分ける形", "東ア-01a 1日目\n西あ-12b 2日目", D1, D2],
    ["同じ日に2か所", "1日目 東ア-01a、西あ-12b\n2日目は不参加", D1, D1],
  ])("%s", (_, text, first, second) => {
    expect(brief(text)).toEqual([[first, "東ア-01a"], [second, "西あ-12b"]]);
  });

  test("前後どちらの日か決められなければ、選ばせる", () => {
    expect(brief("1日目 東ア-01a、西あ-12b 2日目 東イ-03a")).toEqual([
      [D1, "東ア-01a"],
      [null, "西あ-12b", "開催日がない"],
      [D2, "東イ-03a"],
    ]);
  });

  test.each(["8/16 東ア-01a", "4日目 東ア-01a", "2025/12/30 東ア-01a", "12/28(火) 東ア-01a", "2日目\n金曜 東ア-01a"])(
    "イベントに無い日なら、食い違いとする: %s",
    (text) => expect(brief(text)).toEqual([[null, "東ア-01a", "日付が食い違う"]]),
  );

  test("1日開催なら、書いていなくてもその日にする", () => {
    expect(brief("東ア-01a", ONE_DAY)).toEqual([[D3, "東ア-01a"]]);
    expect(brief("予約は12/20まで\n東ア-01a", ONE_DAY)).toEqual([[D3, "東ア-01a"]]);
    expect(brief("2日目 東ア-01a", ONE_DAY)).toEqual([[null, "東ア-01a", "日付が食い違う"]]);
  });

  test("曜日が同じ開催日が2つあれば、曜日では決めない", () => {
    const event = { ...C109, dates: ["2026-12-05", "2026-12-12"] };
    expect(brief("土曜 東ア-01a", event)).toEqual([[null, "東ア-01a", "開催日がない"]]);
  });

  test("開催日は、渡した順ではなく日付の順に数える", () => {
    expect(brief("1日目 東ア-01a", { ...C109, dates: [D3, D1] })).toEqual([[D1, "東ア-01a"]]);
  });

  test("場所が無くても、書かれている開催日を返す", () => {
    expect(parsePost({ text: "2日目に参加します" }, C109)).toEqual({ spaces: [], dates: [D2], warnings: [] });
  });
});

describe("別の回の警告", () => {
  const warningsOf = (text: string, event = C109) => parsePost({ text }, event).warnings;

  test("別の回だけが書かれていれば警告し、場所も要確認にする", () => {
    expect(warningsOf("コミックマーケット108 お品書き\n2日目 東ア-01a")).toEqual(["別の回(C108)のポストかもしれません"]);
    expect(brief("コミケ108 お品書き\n2日目 東ア-01a")).toEqual([[D2, "東ア-01a", "別の回(C108)の表記"]]);
  });

  test("この回も書かれていれば警告しない", () => {
    const text = "C109 2日目 東ア-01a\n既刊はC108の本です";
    expect(warningsOf(text)).toEqual([]);
    expect(brief(text)).toEqual([[D2, "東ア-01a"]]);
  });

  test("ブロック C の場所を、回数と間違えない", () => {
    expect(warningsOf("2日目 南1 C12a")).toEqual([]);
    expect(brief("2日目 南1 C12a")).toEqual([[D2, "南1 C-12a"]]);
  });

  test("イベント名に回数が無ければ、夏コミ・冬コミで比べる", () => {
    const event = { ...C109, name: "冬コミ" };
    expect(warningsOf("夏コミ 2日目 東ア-01a", event)).toEqual(["別の回(夏コミ)のポストかもしれません"]);
    expect(warningsOf("冬コミ 2日目 東ア-01a", event)).toEqual([]);
  });
});

describe("表示名から補う", () => {
  const NAME = "しま@C109 2日目東ア01a";

  test("本文に場所が無く、回数が同じなら使う", () => {
    expect(spacesOf("C109の新刊です", C109, NAME)).toEqual([
      { date: D2, space: { hall: "東", block: "ア", number: 1, side: "a" }, from: "authorName", reasons: [] },
    ]);
  });

  test.each(["新刊です", "C108の新刊です"])("回数が無いか違えば使わない: %s", (text) => {
    expect(spacesOf(text, C109, NAME)).toEqual([]);
  });

  test("本文に場所があれば使わない", () => {
    expect(brief("C109 1日目 西あ-12b", C109, NAME)).toEqual([[D1, "西あ-12b"]]);
  });

  test("日は本文と合わせて決める", () => {
    expect(brief("C109 2日目に出ます", C109, "しま@C109東ア01a")).toEqual([[D2, "東ア-01a"]]);
    expect(brief("C109 1日目に出ます", C109, NAME)).toEqual([[null, "東ア-01a", "日付が食い違う"]]);
  });
});

test("書式の無いテンプレートでは、場所を拾わない", () => {
  const template = { spacePattern: null, hallLabels: [], hasAbSide: false };
  expect(parsePost({ text: "2日目 東ア-01a" }, { ...C109, template })).toEqual({ spaces: [], dates: [D2], warnings: [] });
});

test("同じ場所が2度書かれていても、1つにまとめる", () => {
  expect(brief("2日目 東ア-01a\n場所は東ア01aです")).toEqual([[D2, "東ア-01a"]]);
});

test("空白が長く続いても、すぐに終わる", () => {
  const started = performance.now();
  parsePost({ text: `東${" ".repeat(20_000)}ア`.repeat(3) }, C109);
  expect(performance.now() - started).toBeLessThan(1000);
});
