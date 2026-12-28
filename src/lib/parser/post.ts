import { formatSpace, parseSpace, type Space } from "./space";

export type PostTemplate = { spacePattern: string | null; hallLabels: string[]; hasAbSide: boolean };
export type PostEvent = { name: string; /** 開催日(2026-12-30 の形) */ dates: string[]; template: PostTemplate };
export type Post = { text: string; /** 投稿者の表示名 */ authorName?: string };

export type FoundSpace = {
  /** event.dates のどれか。決められなければ null。 */
  date: string | null;
  /** 読み取れなかった hall・block・side は ""。 */
  space: Space;
  from: "text" | "authorName";
  /** 要確認の理由。空なら確定。 */
  reasons: string[];
};

export type ParsedPost = {
  spaces: FoundSpace[];
  /** 本文に書かれていた開催日。場所を読み取れなかったときの手がかりにする。 */
  dates: string[];
  /** ポスト全体への警告。 */
  warnings: string[];
};

/** 表記の違いをそろえる。改行は、同じ行かどうかの判断に使うので残す。 */
const normalizePost = (text: string) =>
  text
    .replace(/\ufe0f/g, "")
    .replace(/([0-9])\u20e3/g, " $1 ")
    .replace(/[❶❷❸]/g, (c) => ` ${"❶❷❸".indexOf(c) + 1}日目 `)
    .normalize("NFKC")
    .replace(/[‐‑–—―−]/g, "-")
    .replace(/日め/g, "日目")
    .replace(/([一二三四五六七八九十])日目/g, (_, c: string) => `${"一二三四五六七八九十".indexOf(c) + 1}日目`)
    .replace(/(\d)\s+日目/g, "$1日目");

// ---- 開催日 ----

/** 本文にある日の表記。date が null のものは、このイベントに無い日。 */
type DayMark = { start: number; end: number; date: string | null };

const WEEKDAYS = "日月火水木金土";
const weekdayOf = (date: string) => WEEKDAYS[new Date(`${date}T00:00:00Z`).getUTCDay()];

function findDayMarks(t: string, dates: string[], areas: string): DayMark[] {
  const marks: DayMark[] = [];
  const add = (m: RegExpExecArray, date: string | null) =>
    marks.push({ start: m.index, end: m.index + m[0].length, date });

  for (const m of t.matchAll(/(?<!\d)(\d{1,2})日目|(?<![A-Za-z])DAY[\s.-]?(\d{1,2})(?!\d)/gi)) {
    add(m, dates[Number(m[1] ?? m[2]) - 1] ?? null);
  }
  const dateForm = /(?<![\dA-Za-z])(?:(20\d\d)[/年]\s?)?(0?[1-9]|1[0-2])[/月](0?[1-9]|[12]\d|3[01])(?!\d)/g;
  for (const m of t.matchAll(dateForm)) {
    const monthDay = `-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
    add(m, dates.find((date) => (m[1] ? date === m[1] + monthDay : date.endsWith(monthDay))) ?? null);
  }
  const addWeekday = (m: RegExpExecArray, weekday: string) => {
    const same = dates.filter((date) => weekdayOf(date) === weekday);
    // 同じ曜日の開催日が2つあれば、どちらか決められない。
    if (same.length < 2) add(m, same[0] ?? null);
  };
  for (const m of t.matchAll(/\(([日月火水木金土])(?:・?祝)?\)|([日月火水木金土])曜/g)) addWeekday(m, m[1] ?? m[2]);
  // 「C109水東ア01a」「C109 水 東ア01a」。1文字だけなので、開催日にある曜日に限る。
  const bare = new RegExp(String.raw`(?<=\d{3})[${WEEKDAYS}](?=${areas})|(?<=\d{3}\s)[${WEEKDAYS}](?=\s)`, "g");
  for (const m of t.matchAll(bare)) if (dates.some((date) => weekdayOf(date) === m[0])) addWeekday(m, m[0]);

  return marks.sort((a, b) => a.start - b.start);
}

type DayChoice = { date: string | null; conflict: boolean };
const UNKNOWN: DayChoice = { date: null, conflict: false };

/** 並んだ表記から1日に決める。別の日が混ざるか、このイベントに無い日なら食い違いとする。 */
function agree(marks: DayMark[]): DayChoice {
  const found = new Set(marks.map((mark) => mark.date));
  const [date] = found;
  return found.size === 1 && date ? { date, conflict: false } : { date: null, conflict: true };
}

/** すぐ前の表記と、それに続けて書かれたもの(「12/30(水)」など)から決める。 */
const agreeBefore = (marks: DayMark[]) => {
  const last = marks[marks.length - 1];
  return agree(marks.filter((mark) => last.start - mark.end <= 6));
};

/** 場所ごとに開催日を決める。日を前に書く形と後ろに書く形があるので、一度使った表記は次の場所に使わない。 */
function chooseDays(t: string, places: { start: number; end: number }[], allMarks: DayMark[]): DayChoice[] {
  const usedAfter = new Set<DayMark>();
  return places.map(({ start, end }, i) => {
    const lineStart = t.lastIndexOf("\n", start - 1) + 1;
    const lineEnd = t.indexOf("\n", end) < 0 ? t.length : t.indexOf("\n", end);
    // イベントに無い日は「予約は12/20まで」のような別の話が多いので、同じ行の前にあるときだけ見る。
    const marks = allMarks.filter(
      (mark) => !usedAfter.has(mark) && (mark.date || (mark.start >= lineStart && mark.start < end)),
    );

    const inside = marks.filter((mark) => mark.start >= start && mark.start < end);
    if (inside.length) return agree(inside);

    const before = marks.filter((mark) => mark.end <= start);
    const own = before.filter((mark) => mark.start >= (places[i - 1]?.end ?? 0));
    if (own.length) return agreeBefore(own);

    const nextStart = Math.min(lineEnd, places[i + 1]?.start ?? t.length);
    const after = marks.filter((mark) => mark.start >= end && mark.start < nextStart);
    if (after.length) {
      // 「1日目 東ア-01a、西あ-12b 2日目 …」は、前後どちらの日か決められない。
      const attached = /^[\s」』】]{0,4}\(\s?$/.test(t.slice(end, after[0].start));
      if (before.length && !attached) return UNKNOWN;
      after.forEach((mark) => usedAfter.add(mark));
      return agree(after);
    }
    if (before.length) return agreeBefore(before);

    const everywhere = new Set(allMarks.flatMap((mark) => mark.date ?? []));
    return everywhere.size === 1 ? { date: [...everywhere][0], conflict: false } : UNKNOWN;
  });
}

// ---- 場所 ----

// 長い空白の並びで照合が極端に遅くならないよう、区切りの長さに上限を付ける。
const SEP = String.raw`[\s\-ー_/・:"“”'’「」『』【】\[\]()<>〈〉]{0,8}`;
const BLOCK = String.raw`[ァ-ヶぁ-ゖ]|(?<![A-Za-z])[A-Za-z]`;
const SIDE = String.raw`(?:[\s\-]{0,4}([ab](?:[\s,、・/&]{0,4}b)?)(?![A-Za-z]))`;
/** 「20人」「10冊」「32P」などを番号と間違えない。 */
const NOT_COUNT = String.raw`(?!\d|\s{0,4}(?:日|時|分|秒|月|年|円|%|人|名|冊|種|部|枚|点|個|歩|階|回|周|本|ページ|p\b))`;
const HALL = String.raw`([1-8](?:[・,、]?[1-8]){0,3})?(?:${SEP}ホール)?`;

/** 情報の多い形から順に並べる。どれも (地区)(ホール)(ブロック)(番号)(a/b) の順に取り出す。 */
function placeForms(areas: string): RegExp[] {
  const area = `(${areas})(?:地区|館)?`;
  return [
    String.raw`${area}${SEP}${HALL}${SEP}(?:\d{1,2}日目${SEP})?(${BLOCK})${SEP}(?:ブロック|列)?${SEP}(\d{1,2})${NOT_COUNT}${SIDE}?`,
    String.raw`${area}${SEP}([1-8])${SEP}ホール${SEP}()(\d{2})${NOT_COUNT}${SIDE}`,
    String.raw`()()(?<![A-Za-z0-9ァ-ヶぁ-ゖー])([A-Zァ-ヶぁ-ゖ])[\s\-]{0,2}(\d{2})${NOT_COUNT}${SIDE}`,
  ].map((form) => new RegExp(form, "gi"));
}

type Place = { start: number; end: number; space: Space; oneDigit: boolean };

function findPlaces(t: string, areas: string): Place[] {
  const places: Place[] = [];
  for (const form of placeForms(areas)) {
    for (const m of t.matchAll(form)) {
      const [start, end] = [m.index, m.index + m[0].length];
      if (places.some((place) => start < place.end && place.start < end)) continue;
      const [, area = "", halls = "", block = "", number, side = ""] = m;
      let hallNumber = halls.replace(/\D/g, "");
      if (area && !hallNumber) {
        // 「南 k-33b (南1ホール)」
        const tail = new RegExp(String.raw`^[\s"“”」』】)]{0,8}\(?\s?${area}([1-8])ホール`).exec(t.slice(end, end + 30));
        hallNumber = tail?.[1] ?? "";
      }
      places.push({
        start,
        end,
        space: {
          hall: area + hallNumber,
          block,
          number: Number(number),
          side: side.toLowerCase().replace(/[^ab]/g, ""),
        },
        oneDigit: number.length === 1,
      });
    }
  }
  return places.sort((a, b) => a.start - b.start);
}

// ---- イベントの回 ----

// 「C12a」のようなブロック C の場所と間違えないよう、3桁に限る。
const eventNumbers = (t: string) =>
  [...t.matchAll(/(?:(?<![A-Za-z])C|コミケ(?:ット)?|コミックマーケット)\s?(\d{3})(?!\d)/gi)].map((m) => Number(m[1]));

/** 書かれている回と、それがこのイベントかどうか。回数で比べられなければ、夏コミ・冬コミで比べる。 */
function mentionedEvents(t: string, event: PostEvent): { label: string; same: boolean }[] {
  const own = eventNumbers(event.name.normalize("NFKC"));
  const numbers = eventNumbers(t);
  if (own.length && numbers.length) return numbers.map((n) => ({ label: `C${n}`, same: own.includes(n) }));
  const months = event.dates.map((date) => Number(date.slice(5, 7)));
  return [...t.matchAll(/([夏冬])コミ/g)].map((m) => ({
    label: m[0],
    same: months.some((month) => (m[1] === "夏" ? month >= 7 && month <= 9 : month === 12 || month === 1)),
  }));
}

// ---- まとめ ----

/**
 * ポストの本文から、スペース番号と開催日を読み取る。本文に場所が無ければ表示名から補う。
 * 間違って拾うことを、拾えないことより避ける。形がそろわないものには理由を付ける。
 */
export function parsePost(post: Post, event: PostEvent): ParsedPost {
  const { template } = event;
  const dates = event.dates.toSorted();
  // 書式の無いテンプレートでは場所を拾わないが、日を探すのに地区の並びが要る。
  const areas = template.hallLabels.join("|") || "東|西|南";
  const text = normalizePost(post.text);
  const textMarks = findDayMarks(text, dates, areas);
  const textDates = dates.filter((date) => textMarks.some((mark) => mark.date === date));

  const mentions = mentionedEvents(text, event);
  const otherEvent = mentions.some(({ same }) => same) ? undefined : mentions[0]?.label;

  const read = (t: string, marks: DayMark[], from: FoundSpace["from"]): FoundSpace[] => {
    if (!template.spacePattern) return [];
    const places = findPlaces(t, areas);
    const days = chooseDays(t, places, marks);
    const found = places.map(({ start, space, oneDigit }, i): FoundSpace => {
      let { date, conflict } = days[i];
      if (from === "authorName" && !conflict && textDates.length) {
        // 表示名に日が無ければ本文の日を使い、両方にあれば合うかを確かめる。
        if (!date && textDates.length === 1) date = textDates[0];
        else if (date && !textDates.includes(date)) [date, conflict] = [null, true];
      }
      if (!date && !conflict && dates.length === 1) date = dates[0];

      const reasons: string[] = [];
      if (!space.hall) reasons.push("地区がない");
      if (!space.block) reasons.push("ブロックがない");
      if (!space.side && template.hasAbSide) reasons.push("a/bがない");
      if (oneDigit) reasons.push("番号が1桁");
      // 欠けているものが無いのに分けられないなら、形は似ていても別の書式。
      if (!reasons.length && !parseSpace(formatSpace(space), template.spacePattern)) {
        reasons.push("このイベントの書式に合わない");
      }
      if (conflict) reasons.push("日付が食い違う");
      else if (!date) reasons.push("開催日がない");
      const near = mentionedEvents(t.slice(t.lastIndexOf("\n", start - 1) + 1, start), event).at(-1);
      const other = near ? (near.same ? undefined : near.label) : otherEvent;
      if (other) reasons.push(`別の回(${other})の表記`);
      return { date, space, from, reasons };
    });
    const seen = new Set<string>();
    return found.filter((item) => {
      const key = JSON.stringify(item);
      return !seen.has(key) && seen.add(key);
    });
  };

  let spaces = read(text, textMarks, "text");
  if (!spaces.length && post.authorName) {
    const name = normalizePost(post.authorName);
    // 表示名は今のものが返るので、回数がポストと同じときだけ使う。
    const [inName, inText] = [eventNumbers(name), eventNumbers(text)];
    if (inName.length && inName.every((n) => inText.includes(n))) {
      spaces = read(name, findDayMarks(name, dates, areas), "authorName");
    }
  }

  return {
    spaces,
    dates: textDates,
    warnings: otherEvent ? [`別の回(${otherEvent})のポストかもしれません`] : [],
  };
}
