import { parseSpace } from "@/lib/parser/space";

/** 項目ごとに入れたもの。入れていないものは ""。block と number は入力されたままの文字。 */
export type SpacePick = { area: string; hallNumber: string; block: string; number: string; side: string };

export const EMPTY_PICK: SpacePick = { area: "", hallNumber: "", block: "", number: "", side: "" };

/** 入力済みの番号を、項目ごとに分ける。読み取れなければ、どれも入れていない形にする。 */
export function pickFrom(spaceRaw: string, pattern: string | null): SpacePick {
  const space = parseSpace(spaceRaw, pattern);
  if (!space) return EMPTY_PICK;
  return {
    area: space.hall.charAt(0),
    hallNumber: space.hall.slice(1),
    block: space.block,
    number: String(space.number).padStart(2, "0"),
    side: space.side,
  };
}

/**
 * 項目ごとに入れたものを、1つの欄に書いたときと同じ「東4 ア-01a」の形にする。途中なら、入れたところまで。
 * a/b は一度選ぶと外せないので、それだけが残っていても、何も入れていないとみなす。
 */
export function textFrom({ area, hallNumber, block: blockText, number: numberText, side }: SpacePick): string {
  const block = blockText.normalize("NFKC").trim();
  // 番号の欄に入れたものなので、1桁でも番号だと分かる。
  const number = numberText.normalize("NFKC").trim().replace(/^\d$/, "0$&");
  if (!area && !hallNumber && !block && !number) return "";
  return `${area}${hallNumber}${hallNumber && " "}${block}${number && `-${number}`}${side}`.trim();
}
