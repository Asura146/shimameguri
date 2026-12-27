/** 画面とサーバの両方で使う、頒布物と購入の決まり。 */
export const ITEM_TITLE_MAX = 100;
/** 価格×数量が、支払額の上限(BUDGET_MAX)を超えないように決めている。 */
export const PRICE_MAX = 999_999;
export const QTY_MAX = 99;

/** 種別。新刊・既刊・グッズ・セット。 */
export const ITEM_KINDS = ["new", "old", "goods", "set"] as const;
/** 優先度。高い順に、絶対・できれば・余裕があれば。 */
export const PRIORITIES = ["must", "want", "maybe"] as const;
/** 購入のきっかけ。頒布物を登録して買う予定だったものと、リストに無くその場で買ったもの(突発購入)。 */
export const PURCHASE_SOURCES = ["planned", "impulse"] as const;
/** 突発購入の、サークル名かスペース番号の長さ。 */
export const PLACE_MAX = 100;
/** 購入状況。未購入・購入済・売切・断念。 */
export const PURCHASE_STATUSES = ["planned", "bought", "sold_out", "given_up"] as const;
