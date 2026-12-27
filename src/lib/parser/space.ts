/** スペース番号を分けたもの。hall は「東」か、ホール番号まで分かれば「東4」「東456」。 */
export type Space = { hall: string; block: string; number: number; side: string };

/** 全角・半角や区切りの違いをそろえる。「東ｱ列－01A」も「東ア01a」になる。 */
export const normalizeSpace = (text: string) =>
  text
    .normalize("NFKC")
    .replace(/地区|館|ホール|ブロック|列/g, "")
    .replace(/[\s\-‐‑–—―−ー_/・,、.:"“”'‘’「」『』【】[\]()<>〈〉]/g, "")
    // ブロックは大文字と小文字で別の場所になるので、a/b だけをそろえる。
    .replace(/(\d)([AB]{1,2})$/i, (_, digit: string, side: string) => digit + side.toLowerCase());

/** テンプレートの書式で分ける。書式が無いか、合わなければ null。 */
export function parseSpace(text: string, pattern: string | null): Space | null {
  const groups = pattern ? new RegExp(pattern).exec(normalizeSpace(text))?.groups : undefined;
  if (!groups) return null;
  return {
    hall: groups.hall + (groups.hallNumber ?? ""),
    block: groups.block,
    number: Number(groups.number),
    side: groups.side ?? "",
  };
}

/** 東ア-01a、東456 ア-01a */
export const formatSpace = ({ hall, block, number, side }: Space) =>
  `${hall}${hall.length > 1 ? " " : ""}${block}-${String(number).padStart(2, "0")}${side}`;

export type Placed = { spaceRaw: string; space: Space | null };

const naturalOrder = new Intl.Collator("ja", { numeric: true });
const byCode = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * ホール・ブロック・番号の順に並べる比べ方。地区の順は hallLabels に従う。
 * 分けられなかったものは書かれたままの順でその後ろに、番号が空のものは最後に置く。
 */
export function compareSpaces(hallLabels: string[]) {
  const area = (space: Space) => {
    const index = hallLabels.indexOf(space.hall.charAt(0));
    return index < 0 ? hallLabels.length : index;
  };
  return (a: Placed, b: Placed): number => {
    if (a.space && b.space) {
      return (
        area(a.space) - area(b.space) ||
        byCode(a.space.hall, b.space.hall) ||
        byCode(a.space.block, b.space.block) ||
        a.space.number - b.space.number ||
        byCode(a.space.side, b.space.side)
      );
    }
    if (a.space || b.space) return a.space ? -1 : 1;
    if (!a.spaceRaw || !b.spaceRaw) return Number(!a.spaceRaw) - Number(!b.spaceRaw);
    return naturalOrder.compare(normalizeSpace(a.spaceRaw), normalizeSpace(b.spaceRaw));
  };
}
