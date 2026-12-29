import { Dexie, type Table } from "dexie";
import type { LoadedEvent } from "@/features/circles/api";
import type { ImpulseInput } from "@/features/impulse/api";
import type { PurchaseState } from "@/features/purchases/api";
import type { ImageSize } from "@/server/image-rules";

/** 「当日用ダウンロード」で端末に保存した、イベント1つ分の内容。 */
export type SavedEvent = { userId: string; eventId: string; savedAt: number; data: LoadedEvent };

/** この端末で記録した、購入状況と支払額。購入ごとに最後の1件だけを持つ。 */
export type RecordEntry = PurchaseState & {
  userId: string;
  eventId: string;
  /** 購入の ID。頼まれたお使いの記録では、お使いの ID。 */
  purchaseId: string;
  /** 頼まれたお使いの記録か。送り先が変わる。 */
  isErrand?: boolean;
  /** 同期できなかったときに、どれのことかを伝えるため。 */
  title: string;
  recordedAt: string;
  /** 記録したときに知っていた記録の日時。サーバが、知らずに重なった記録と見分ける。 */
  seen: string[];
  /**
   * waiting は同期待ち、rejected は頒布物が消されているなどで断られたもの。
   * synced は同期済み。同期の前に読み始めた古い一覧が後から届いても、記録が戻って見えないように少し残す。
   */
  state: "waiting" | "synced" | "rejected";
  syncedAt?: number;
};

/** この端末で記録した突発購入。state の意味は RecordEntry と同じ。 */
export type ImpulseEntry = ImpulseInput & {
  userId: string;
  eventId: string;
  state: RecordEntry["state"];
  syncedAt?: number;
};

/**
 * この端末で付けた、突発購入の写真。中身は images に入れる。state の意味は RecordEntry と同じ。
 * 金額の記録を写真のせいで遅らせないよう、突発購入とは別に送る。
 */
export type PhotoEntry = {
  userId: string;
  eventId: string;
  impulseId: string;
  imageId: string;
  /** 同期できなかったときに、どれのことかを伝えるため。 */
  place: string;
  addedAt: number;
  state: RecordEntry["state"];
  syncedAt?: number;
};

/** 端末に保存した画像の中身。Blob のままだと保存に失敗するブラウザがあるので、ArrayBuffer で持つ。 */
export type SavedImage = {
  userId: string;
  eventId: string;
  imageId: string;
  size: ImageSize;
  type: string;
  data: ArrayBuffer;
};

type OfflineDb = Dexie & {
  events: Table<SavedEvent, [string, string]>;
  records: Table<RecordEntry, [string, string]>;
  impulses: Table<ImpulseEntry, [string, string]>;
  photos: Table<PhotoEntry, [string, string]>;
  images: Table<SavedImage, [string, string, ImageSize]>;
};

/** 1台を何人かで使っても混ざらないよう、どれもログインしている人ごとに分ける。 */
export const db = new Dexie("shimameguri") as OfflineDb;
db.version(1).stores({
  events: "[userId+eventId], userId",
  records: "[userId+purchaseId], userId, [userId+eventId], [userId+state]",
});
db.version(2).stores({
  impulses: "[userId+id], userId, [userId+eventId], [userId+state]",
});
db.version(3).stores({
  photos: "[userId+impulseId], userId, [userId+eventId], [userId+state]",
  images: "[userId+imageId+size], userId, [userId+eventId]",
});
