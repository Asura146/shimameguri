/** 画面とサーバの両方で使う、お使いの決まり。 */
/** 売り切れていたときの指示。代わりのものを買う・諦める・連絡する。 */
export const ERRAND_FALLBACKS = ["contact", "give_up", "substitute"] as const;
/**
 * 返事待ち・承諾・辞退・取り消し。
 * 圏外で買った記録が後から届いても受け取れるよう、辞退や取り消しをしても行は消さない。
 */
export const ERRAND_STATUSES = ["pending", "accepted", "declined", "cancelled"] as const;
export type ErrandStatus = (typeof ERRAND_STATUSES)[number];

/** 依頼先の候補の理由。勧める順に、同じサークル・同じブロック・その日に参加。 */
export const CANDIDATE_REASONS = ["circle", "block", "day"] as const;

/** まとめて頼める件数。 */
export const ERRANDS_AT_ONCE_MAX = 100;
