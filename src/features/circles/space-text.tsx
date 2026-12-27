import { formatSpace, type Placed } from "@/lib/parser/space";

/** スペース番号。分けられなかったものは、入力されたまま出す。 */
export function SpaceText({ space, spaceRaw }: Placed) {
  return space ? formatSpace(space) : spaceRaw || "スペース未定";
}
