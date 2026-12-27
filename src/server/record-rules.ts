import type { PURCHASE_STATUSES } from "./item-rules";

/** 購入の記録。recordedAt は、端末で記録した日時(ミリ秒)。 */
export type PurchaseState = {
  status: (typeof PURCHASE_STATUSES)[number];
  paidAmount: number | null;
  recordedAt: number;
};
type Saved = Omit<PurchaseState, "recordedAt"> & { recordedAt: number | null };
/** seen は、記録した人が知っていた記録の日時。知ったうえで変えたのか、知らずに重なったのかを見分ける。 */
type Incoming = PurchaseState & { seen: number[] };

/**
 * 届いた記録を保存するかを決める。保存するなら新しい内容、今のまま残すなら null を返す。
 *
 * 圏外で記録したものは遅れて届くので、届いた順ではなく記録した順で、後のものを残す。
 * ただし「購入済」は、それを知らずに記録した「未購入」では消さない。知ったうえでの「元に戻す」は通す。
 */
export function resolveRecord(saved: Saved, { seen, ...incoming }: Incoming): PurchaseState | null {
  // まだ誰も記録していない。
  if (saved.recordedAt === null) return incoming;
  // 応答が届かなかった記録の、送り直し。
  if (saved.recordedAt === incoming.recordedAt) return null;
  if (!seen.includes(saved.recordedAt)) {
    if (saved.status === "bought" && incoming.status === "planned") return null;
    const keepsBought = saved.status === "planned" && incoming.status === "bought";
    if (!keepsBought && incoming.recordedAt < saved.recordedAt) return null;
  }
  // 端末の時計がずれていても、保存した順に日時が進むようにする。端末はこの日時で新しいほうを選ぶ。
  return { ...incoming, recordedAt: Math.max(incoming.recordedAt, saved.recordedAt + 1) };
}
