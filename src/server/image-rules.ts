/** 画面とサーバの両方で使う、画像の決まり。 */
export const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
export type ImageType = (typeof IMAGE_TYPES)[number];

/** 画像を付ける先。サークルのアイコン、配置のお品書き、頒布物、突発購入、会場マップのページ。 */
export const IMAGE_KINDS = ["icon", "menu", "item", "impulse", "map"] as const;
export type ImageKind = (typeof IMAGE_KINDS)[number];

/** full は拡大して見るもの、thumb は一覧に出す小さいもの。 */
export const IMAGE_SIZES = ["full", "thumb"] as const;
export type ImageSize = (typeof IMAGE_SIZES)[number];

/** 送れる1枚の大きさ。Nginx の client_max_body_size は、これより大きくしておく。 */
export const IMAGE_MB_MAX = 20;
export const IMAGE_BYTES_MAX = IMAGE_MB_MAX * 1024 * 1024;
/** 縦×横の上限。小さなファイルに見せかけた巨大な画像で、サーバのメモリを使い切らないようにする。 */
export const IMAGE_PIXELS_MAX = 80_000_000;
/** 保存するときの長い辺の上限。お品書きは細かい字を読むので、原寸のまま残す。 */
export const IMAGE_EDGE_MAX: Record<ImageKind, number | null> = {
  icon: 512,
  menu: null,
  item: 2048,
  impulse: 2048,
  // iPhone の Canvas で描ける上限(縦×横で約1678万画素)に収まる大きさ。
  map: 4096,
};
export const THUMB_EDGE = 400;

/** 1つの配置に付けられるお品書きの数。 */
export const MENUS_MAX = 20;
/** 1人が作ったイベント全部で保存できる量。誰でも新規登録できるので、サーバの容量を使い切られないようにする。 */
export const OWNER_BYTES_MAX = 3 * 1024 ** 3;
