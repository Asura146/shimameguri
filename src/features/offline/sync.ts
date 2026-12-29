import { readCurrentUser } from "@/features/auth/current-user";
import { recordErrand } from "@/features/errands/api";
import { uploadImage } from "@/features/images/api";
import { sendImpulse } from "@/features/impulse/api";
import { recordPurchase } from "@/features/purchases/api";
import { db, type ImpulseEntry, type RecordEntry } from "./db";
import { applyRecords } from "./records";
import { savedData } from "./saved-events";

/** 同期済みの記録を残しておく時間。読み込みの待ち時間の上限より、十分に長くする。 */
const KEEP_SYNCED = 24 * 60 * 60 * 1000;

type Sent = Awaited<ReturnType<typeof recordPurchase>>;

/** 送った結果を端末に反映する。サーバがほかの端末の記録を残したときは、その内容に替わる。 */
async function settle(entry: RecordEntry, sent: Extract<Sent, { result: "saved" | "rejected" }>) {
  const key: [string, string] = [entry.userId, entry.purchaseId];
  await db.transaction("rw", db.events, db.records, async () => {
    const current = await db.records.get(key);
    if (!current) return;
    // 送っている間に、もう一度記録していた。新しいほうは次に送る。
    if (current.recordedAt !== entry.recordedAt) {
      const isMine =
        sent.result === "saved" && sent.saved.status === entry.status && sent.saved.paidAmount === entry.paidAmount;
      if (isMine) await db.records.update(key, { seen: [...current.seen, sent.saved.recordedAt] });
      return;
    }
    if (sent.result === "rejected") {
      await db.records.update(key, { state: "rejected" });
      return;
    }
    const synced: RecordEntry = { ...current, ...sent.saved, state: "synced", syncedAt: Date.now() };
    await db.records.put(synced);
    const saved = await db.events.get([entry.userId, entry.eventId]);
    if (saved) {
      const data = savedData(saved);
      const purchases = applyRecords(data.purchases, [synced]);
      const errands = applyRecords(data.errands, [synced]);
      await db.events.put({ ...saved, data: { ...data, purchases, errands } });
    }
  });
}

/** 同期待ちの記録を、記録した順に送る。通信できないかログインが切れていたら、残りは次の機会に送る。 */
export async function sendWaiting(
  userId: string,
  send: typeof recordPurchase = recordPurchase,
  sendErrand: typeof recordErrand = recordErrand,
) {
  await db.records
    .where("[userId+state]")
    .equals([userId, "synced"])
    .filter(({ syncedAt = 0 }) => syncedAt < Date.now() - KEEP_SYNCED)
    .delete();
  const waiting = await db.records.where("[userId+state]").equals([userId, "waiting"]).sortBy("recordedAt");
  for (const entry of waiting) {
    const { status, paidAmount, recordedAt, seen } = entry;
    const json = { status, paidAmount, recordedAt, seen };
    const sent = await (entry.isErrand ? sendErrand(entry.purchaseId, json) : send(entry.eventId, entry.purchaseId, json));
    if (sent.result === "failed") return;
    await settle(entry, sent);
  }
}

/** 突発購入を送った結果を、端末に反映する。 */
async function settleImpulse(entry: ImpulseEntry, sent: Extract<Awaited<ReturnType<typeof sendImpulse>>, { result: "saved" | "rejected" }>) {
  const key: [string, string] = [entry.userId, entry.id];
  await db.transaction("rw", db.events, db.impulses, db.photos, async () => {
    // イベントの削除などで、送っている間に端末から消えていた。
    if (!(await db.impulses.get(key))) return;
    if (sent.result === "rejected") {
      await db.impulses.update(key, { state: "rejected" });
      await db.photos.update(key, { state: "rejected" });
      return;
    }
    await db.impulses.update(key, { state: "synced", syncedAt: Date.now() });
    const saved = await db.events.get([entry.userId, entry.eventId]);
    if (!saved) return;
    const data = savedData(saved);
    if (data.impulses.some(({ id }) => id === entry.id)) return;
    await db.events.put({ ...saved, data: { ...data, impulses: [...data.impulses, sent.saved] } });
  });
}

/** 同期待ちの突発購入を、記録した順に送る。やり直し方は sendWaiting と同じ。 */
export async function sendWaitingImpulses(userId: string, send: typeof sendImpulse = sendImpulse) {
  await db.impulses
    .where("[userId+state]")
    .equals([userId, "synced"])
    .filter(({ syncedAt = 0 }) => syncedAt < Date.now() - KEEP_SYNCED)
    .delete();
  const waiting = await db.impulses.where("[userId+state]").equals([userId, "waiting"]).sortBy("recordedAt");
  for (const entry of waiting) {
    const { id, place, amount, dayId, recordedAt } = entry;
    const sent = await send(entry.eventId, { id, place, amount, dayId, recordedAt });
    if (sent.result === "failed") return;
    await settleImpulse(entry, sent);
  }
}

/** 突発購入の写真を送る。突発購入が届いてからでないと付けられないので、sendWaitingImpulses のあとに呼ぶ。 */
export async function sendWaitingPhotos(userId: string, send: typeof uploadImage = uploadImage) {
  const old = await db.photos
    .where("[userId+state]")
    .equals([userId, "synced"])
    .filter(({ syncedAt = 0 }) => syncedAt < Date.now() - KEEP_SYNCED)
    .toArray();
  for (const { impulseId, imageId, eventId } of old) {
    await db.photos.delete([userId, impulseId]);
    // ダウンロード済みのイベントの画像は、saveImages が片付ける。
    if (!(await db.events.get([userId, eventId]))) await db.images.delete([userId, imageId, "full"]);
  }
  const waiting = await db.photos.where("[userId+state]").equals([userId, "waiting"]).sortBy("addedAt");
  for (const { eventId, impulseId, imageId } of waiting) {
    const key: [string, string] = [userId, impulseId];
    if ((await db.impulses.get(key))?.state === "waiting") continue;
    const image = await db.images.get([userId, imageId, "full"]);
    if (!image) {
      await db.photos.delete(key);
      continue;
    }
    const target = { id: imageId, kind: "impulse", targetId: impulseId } as const;
    const sent = await send(eventId, target, new Blob([image.data], { type: image.type }));
    if (sent.result === "failed") return;
    await db.transaction("rw", db.events, db.photos, async () => {
      // 送っている間に、編集の画面で替えたか、端末から消していた。
      if ((await db.photos.get(key))?.imageId !== imageId) return;
      if (sent.result === "rejected") {
        await db.photos.update(key, { state: "rejected" });
        return;
      }
      await db.photos.update(key, { state: "synced", syncedAt: Date.now() });
      const saved = await db.events.get([userId, eventId]);
      if (!saved) return;
      const data = savedData(saved);
      const impulses = data.impulses.map((impulse) => (impulse.id === impulseId ? { ...impulse, imageId } : impulse));
      await db.events.put({ ...saved, data: { ...data, impulses } });
    });
  }
}

let running: Promise<void> | null = null;
let again = false;

/** 同期する。重ねて呼ばれたら1つずつ動かし、途中で増えた記録も送る。 */
export function syncRecords(): Promise<void> {
  if (running) {
    again = true;
    return running;
  }
  running = (async () => {
    try {
      do {
        again = false;
        const userId = readCurrentUser()?.id;
        if (userId) {
          await sendWaiting(userId);
          await sendWaitingImpulses(userId);
          await sendWaitingPhotos(userId);
        }
      } while (again);
    } catch {
      // 端末内DBを使えないとき。記録は残っているので、次の機会にやり直す。
    } finally {
      running = null;
    }
  })();
  return running;
}
