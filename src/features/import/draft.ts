import type { ListedExhibit } from "@/features/circles/api";
import type { EventDetail } from "@/features/events/api";
import { formatYen } from "@/features/events/format";
import type { FoundSpace, ParsedPost } from "@/lib/parser/post";
import { normalizeName } from "@/lib/normalize-name";
import { formatSpace, parseSpace, type Space } from "@/lib/parser/space";

/** 登録済みのサークルと、開催日ごとの配置。 */
export type KnownCircle = ListedExhibit["circle"] & { exhibits: ListedExhibit[] };

export function groupCircles(exhibits: ListedExhibit[]): KnownCircle[] {
  const circles = new Map<string, KnownCircle>();
  for (const exhibit of exhibits) {
    const known = circles.get(exhibit.circle.id);
    if (known) known.exhibits.push(exhibit);
    else circles.set(exhibit.circle.id, { ...exhibit.circle, exhibits: [exhibit] });
  }
  return [...circles.values()].toSorted((a, b) => a.name.localeCompare(b.name, "ja"));
}

/** 「しま@C109 2日目東ア01a」のような表示名から、後ろに付けた告知を除く。 */
export const nameFrom = (authorName: string) => /^(.*?)\s*[@＠]/.exec(authorName)?.[1].trim() || authorName.trim();

/** 投稿者のサークルを探す。X ID が合うものを先に、無ければ名前が同じものを選ぶ。 */
export function findCircle(circles: KnownCircle[], { xHandle, authorName }: { xHandle: string; authorName: string }) {
  const handle = xHandle.toLowerCase();
  const byHandle = handle && circles.find(({ authors }) => authors.some((author) => author.xHandle.toLowerCase() === handle));
  if (byHandle) return byHandle;
  const name = normalizeName(nameFrom(authorName));
  if (!name) return undefined;
  return circles.find((circle) => [circle.name, ...circle.authors.map((author) => author.name)].some((known) => normalizeName(known) === name));
}

/** 確認画面の、開催日ごとの配置。reasons は要確認の理由で、found が無いときは読み取れなかったもの。 */
export type PlaceDraft = { dayId: string; spaceRaw: string; found: Pick<FoundSpace, "from" | "reasons"> | null };

/** 欠けたところがあっても、読み取れたところまでを書く。 */
const roughSpace = (space: Space) => (space.block ? formatSpace(space) : formatSpace(space).replace(/ ?-/, " "));

/**
 * 読み取った結果から、確認画面の初めの内容を作る。
 * 日が書かれていなければ、選んでいる開催日にしておく。食い違うときは決めずに選ばせる。
 * 1日だけのイベントは、選ぶ欄が無いので、食い違うときもその日にする。食い違うことは reasons で伝える。
 */
export function placesFrom(
  parsed: ParsedPost,
  days: EventDetail["days"],
  selectedDayId: string | undefined,
  circle: KnownCircle | undefined,
): PlaceDraft[] {
  const onlyDayId = days.length === 1 ? days[0].id : undefined;
  const dayOf = (date: string | null) => onlyDayId ?? days.find((day) => day.date === date)?.id;
  if (parsed.spaces.length === 0) {
    const written = parsed.dates.length === 1 ? dayOf(parsed.dates[0]) : undefined;
    // 画像だけを足すときに、配置の無い日を増やさないよう、登録済みの日を先に選ぶ。
    const known = circle?.exhibits.map(({ dayId }) => dayId) ?? [];
    const fallback = known.length === 0 || known.includes(selectedDayId ?? "") ? selectedDayId : known[0];
    return [{ dayId: written ?? fallback ?? onlyDayId ?? "", spaceRaw: "", found: null }];
  }
  const used = new Set(parsed.spaces.map(({ date }) => dayOf(date)));
  return parsed.spaces.map(({ date, space, from, reasons }) => {
    let dayId = dayOf(date);
    if (!dayId && selectedDayId && !reasons.includes("日付が食い違う") && !used.has(selectedDayId)) {
      dayId = selectedDayId;
      used.add(dayId);
    }
    return { dayId: dayId ?? "", spaceRaw: roughSpace(space), found: { from, reasons } };
  });
}

/** 書き方が違うだけの、同じ場所か。 */
export function isSameSpace(a: string, b: string, pattern: string | null) {
  const key = (text: string) => {
    const space = parseSpace(text, pattern);
    return space ? formatSpace(space) : text.normalize("NFKC").trim();
  };
  return key(a) === key(b);
}

type Changes = {
  event: Pick<EventDetail, "days" | "template">;
  circle: KnownCircle;
  places: { dayId: string; spaceRaw: string }[];
  /** 著者として足す投稿者の X ID か名前。 */
  author?: string;
  prices: { title: string; before: number | null; after: number | null }[];
  newTitles: string[];
  imageCount: number;
};

/** 登録済みのサークルを、どう変えることになるか。保存する前に見せる。 */
export function changesOf({ event, circle, places, author, prices, newTitles, imageCount }: Changes): string[] {
  const { days, template } = event;
  return [
    ...places.flatMap(({ dayId, spaceRaw }) => {
      const day = days.find(({ id }) => id === dayId);
      if (!day) return [];
      const exhibit = circle.exhibits.find((known) => known.dayId === dayId);
      const space = spaceRaw.trim();
      if (!exhibit) return [`${day.label}の配置を追加: ${space || "スペース未定"}`];
      if (!space || isSameSpace(space, exhibit.spaceRaw, template.spacePattern)) return [];
      return [`${day.label}のスペース: ${exhibit.spaceRaw || "未定"} → ${space}`];
    }),
    ...(author ? [`著者を追加: ${author}`] : []),
    ...prices.map(({ title, before, after }) => `「${title}」の価格: ${formatYen(before)} → ${formatYen(after)}`),
    ...newTitles.map((title) => `頒布物を追加: ${title}`),
    ...(imageCount > 0 ? [`お品書きの画像を追加: ${imageCount}枚`] : []),
  ];
}
