import { IMAGE_EDGE_MAX } from "@/server/image-rules";

/** iPhone の Canvas で描ける画素数の上限は 4096×4096。少し余裕を持たせる。 */
const PIXELS_MAX = 16_000_000;

/** PDF のページを画像にするときの倍率。拡大しても字を読めるよう、上限の範囲で一番大きくする。 */
export function pageScale(width: number, height: number) {
  const edge = IMAGE_EDGE_MAX.map ?? Infinity;
  return Math.min(edge / Math.max(width, height), Math.sqrt(PIXELS_MAX / (width * height)));
}
