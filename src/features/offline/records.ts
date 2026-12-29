import type { Purchase, PurchaseRecord, PurchaseState } from "@/features/purchases/api";
import { db, type RecordEntry } from "./db";
import { deletePhotos } from "./impulses";

const time = (date: string | null) => (date === null ? -Infinity : Date.parse(date));

/** 読んだ一覧に、この端末での記録を重ねる。同期待ちは必ず、同期済みは読んだ内容より新しいときだけ使う。 */
export function applyRecords<P extends PurchaseState & { id: string }>(purchases: P[], entries: RecordEntry[]): P[] {
  const byId = new Map(entries.map((entry) => [entry.purchaseId, entry]));
  return purchases.map((purchase) => {
    const entry = byId.get(purchase.id);
    if (!entry || entry.state === "rejected") return purchase;
    if (entry.state === "synced" && time(entry.recordedAt) <= time(purchase.recordedAt)) return purchase;
    const { status, paidAmount, recordedAt } = entry;
    return { ...purchase, status, paidAmount, recordedAt };
  });
}

/** 購入状況と支払額を、端末に記録する。サーバへは syncRecords が送る。purchase は、画面に出しているもの。 */
export async function addRecord(
  { userId, eventId, isErrand = false }: { userId: string; eventId: string; isErrand?: boolean },
  { id, recordedAt, item }: Pick<Purchase, "id" | "recordedAt"> & { item: Pick<Purchase["item"], "title"> },
  change: PurchaseRecord,
) {
  await db.transaction("rw", db.records, async () => {
    const before = await db.records.get([userId, id]);
    const known = recordedAt === null ? [] : [recordedAt];
    // 送った記録の応答が届いていないこともあるので、同期待ちのものを書き換えるときは、その日時も覚えておく。
    const seen = before?.state === "waiting" ? [...before.seen, before.recordedAt] : known;
    // 端末の時計が遅れていても、知っている記録より後の日時にする。
    const now = Math.max(Date.now(), ...seen.map((date) => Date.parse(date) + 1));
    await db.records.put({
      ...change,
      userId,
      eventId,
      purchaseId: id,
      isErrand,
      title: item.title,
      recordedAt: new Date(now).toISOString(),
      seen,
      state: "waiting",
    });
  });
}

/** 同期待ちの数。端末内DBを使えなければ、記録も無い。 */
export async function countWaiting(userId: string) {
  const counts = [db.records, db.impulses, db.photos].map((table) =>
    table.where("[userId+state]").equals([userId, "waiting"]).count().catch(() => 0),
  );
  return (await Promise.all(counts)).reduce((sum, count) => sum + count, 0);
}

/** 断られた記録の知らせを閉じる。 */
export async function discardRejected(userId: string) {
  await deletePhotos(await db.photos.where("[userId+state]").equals([userId, "rejected"]).toArray());
  await Promise.all(
    [db.records, db.impulses].map((table) => table.where("[userId+state]").equals([userId, "rejected"]).delete()),
  );
}
