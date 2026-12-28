/** 画面とサーバの両方で使う、グループと共有の決まり。 */
/** イベントでできること。owner は持ち主、viewer はグループで共有されて見るだけの人。 */
export type EventRole = "owner" | "viewer";
/** サークルや購入などを変えられるか。共有されたイベントは、見ることだけができる。 */
export const canEdit = (role: EventRole) => role === "owner";

export const GROUP_NAME_MAX = 100;
/** 1つのグループに入れる人数。まとめたリストを一度に読むので、上限を付ける。 */
export const GROUP_MEMBERS_MAX = 30;
/** 招待リンクを使える日数。 */
export const INVITE_DAYS = [1, 7, 30] as const;
/** 1つのグループで、同時に使える招待リンクの数。 */
export const INVITES_MAX = 10;
