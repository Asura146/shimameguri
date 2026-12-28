/** 画面とサーバの両方で使う、お品書きの取り込みの決まり。 */
/** X の長文ポストの上限(25,000字)に合わせる。 */
export const POST_TEXT_MAX = 25_000;
export const POST_URL_MAX = 500;
/** 1回の取り込みで足せる頒布物の数。 */
export const IMPORT_ITEMS_MAX = 50;

export const IMPORT_ROUTES = ["parser"] as const;
/** draft は確認していない下書き、confirmed はサークルに保存したもの。 */
export const IMPORT_STATUSES = ["draft", "confirmed"] as const;

/** 取り込んだポスト。分からないものは ""。 */
export type ImportedPost = {
  text: string;
  /** 投稿者の表示名。 */
  authorName: string;
  /** @ を除いた、投稿者の X の ID。 */
  xHandle: string;
  /** X から読んだ本文が、「…」で途中までになっている。 */
  truncated: boolean;
};
