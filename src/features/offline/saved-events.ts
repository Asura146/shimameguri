import { readCurrentUser } from "@/features/auth/current-user";
import type { CircleView, LoadedEvent } from "@/features/circles/api";
import type { EventSummary } from "@/features/events/api";
import { today } from "@/features/events/format";
import { clearShared } from "@/features/import/shared";
import { db, type SavedEvent } from "./db";
import { applyImpulses, applyPhotos } from "./impulses";
import { applyRecords } from "./records";
import { saveImages } from "./saved-images";

/** 前の版で保存したものには、突発購入(impulses と readAt)や画像の ID、会場マップ、権限、お使いが無い。 */
export const savedData = ({ data }: SavedEvent): LoadedEvent => ({
  ...data,
  // 共有ができる前は、開けるのは持ち主だけだった。
  event: { ...data.event, role: data.event.role ?? "owner", shared: data.event.shared ?? null, inGroup: data.event.inGroup ?? false },
  exhibits: data.exhibits.map((exhibit) => ({
    ...exhibit,
    menuImageIds: exhibit.menuImageIds ?? [],
    circle: { ...exhibit.circle, iconImageId: exhibit.circle.iconImageId ?? null },
  })),
  purchases: data.purchases.map((purchase) => ({
    ...purchase,
    errand: purchase.errand ?? null,
    item: { ...purchase.item, imageId: purchase.item.imageId ?? null },
  })),
  impulses: (data.impulses ?? []).map((impulse) => ({ ...impulse, imageId: impulse.imageId ?? null })),
  maps: data.maps ?? [],
  errands: data.errands ?? [],
  readAt: data.readAt ?? 0,
});

/** 読んだ内容を端末に保存する。読んでいる間に同期した記録があれば、それも反映する。 */
export async function saveEvent(userId: string, data: LoadedEvent) {
  const eventId = data.event.id;
  await db.transaction("rw", db.events, db.records, db.impulses, db.photos, async () => {
    const synced = await db.records
      .where("[userId+eventId]")
      .equals([userId, eventId])
      .filter(({ state }) => state === "synced")
      .toArray();
    const purchases = applyRecords(data.purchases, synced);
    const errands = applyRecords(data.errands, synced);
    const syncedImpulses = await db.impulses
      .where("[userId+eventId]")
      .equals([userId, eventId])
      .filter(({ state }) => state === "synced")
      .toArray();
    const photos = await db.photos
      .where("[userId+eventId]")
      .equals([userId, eventId])
      .filter(({ state }) => state === "synced")
      .toArray();
    await db.events.put({
      userId,
      eventId,
      savedAt: Date.now(),
      data: { ...applyPhotos(applyImpulses(data, syncedImpulses), photos), purchases, errands },
    });
  });
}

/** イベントを読めたときに呼ぶ。ダウンロード済みなら新しい内容に替え、見つからなくなっていたら消す。 */
export async function refreshSaved(eventId: string, data: LoadedEvent | null) {
  const userId = readCurrentUser()?.id;
  if (!userId || (await db.events.where({ userId, eventId }).count()) === 0) return;
  if (data) {
    await saveEvent(userId, data);
    await saveImages(userId, data);
  } else {
    await db.events.delete([userId, eventId]);
    await db.images.where("[userId+eventId]").equals([userId, eventId]).delete();
  }
}

/** イベントを削除したあとに呼ぶ。 */
export async function forgetEvent(eventId: string) {
  const userId = readCurrentUser()?.id;
  if (!userId) return;
  await db.events.delete([userId, eventId]);
  await db.records.where("[userId+eventId]").equals([userId, eventId]).delete();
  await db.impulses.where("[userId+eventId]").equals([userId, eventId]).delete();
  await db.photos.where("[userId+eventId]").equals([userId, eventId]).delete();
  await db.images.where("[userId+eventId]").equals([userId, eventId]).delete();
}

/** ログアウトしたあとに呼ぶ。その人の内容を端末に残さない。 */
export async function forgetUser(userId: string) {
  await db.events.where({ userId }).delete();
  await db.records.where({ userId }).delete();
  await db.impulses.where({ userId }).delete();
  await db.photos.where({ userId }).delete();
  await db.images.where({ userId }).delete();
  await clearShared();
}

/** 以下は、圏外で API の代わりに読むもの。保存していなければ null を返す。 */
export async function readSavedCircles(eventId: string): Promise<LoadedEvent | null> {
  const userId = readCurrentUser()?.id;
  const saved = userId ? await db.events.get([userId, eventId]) : undefined;
  return saved ? savedData(saved) : null;
}

export async function readSavedCircle(key: string): Promise<CircleView | null> {
  const [eventId, circleId] = key.split("/");
  const saved = await readSavedCircles(eventId);
  const exhibits = saved?.exhibits.filter(({ circle }) => circle.id === circleId) ?? [];
  if (!saved || exhibits.length === 0) return null;
  const exhibitIds = exhibits.map(({ id }) => id);
  return {
    event: saved.event,
    circle: { ...exhibits[0].circle, exhibits },
    purchases: saved.purchases.filter(({ item }) => exhibitIds.includes(item.exhibitId)),
    impulses: saved.impulses.filter(({ exhibitId }) => exhibitId !== null && exhibitIds.includes(exhibitId)),
    maps: saved.maps,
  };
}

export async function readSavedEvents(): Promise<{ events: EventSummary[]; today: string } | null> {
  const userId = readCurrentUser()?.id;
  const saved = userId ? await db.events.where({ userId }).toArray() : [];
  if (saved.length === 0) return null;
  const events = saved.map(({ data: { event } }) => ({
    id: event.id,
    name: event.name,
    venue: event.venue,
    dates: event.days.map(({ date }) => date),
  }));
  return { events, today: today() };
}
