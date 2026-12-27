import { readCurrentUser } from "@/features/auth/current-user";
import type { LoadedEvent } from "@/features/circles/api";
import type { ImpulseInput } from "@/features/impulse/api";
import { db, type ImpulseEntry, type PhotoEntry } from "./db";

/**
 * 読んだ突発購入に、この端末で記録したものを足す。
 * 同期済みのものは、同期が終わる前に読み始めた一覧にだけ足す。後で読んだ一覧に無ければ、消されたということ。
 */
export function applyImpulses<T extends Pick<LoadedEvent, "impulses" | "readAt">>(data: T, entries: ImpulseEntry[]): T {
  const known = new Set(data.impulses.map(({ id }) => id));
  const added = entries
    .filter(
      ({ id, state, syncedAt = 0 }) =>
        !known.has(id) && (state === "waiting" || (state === "synced" && syncedAt >= data.readAt)),
    )
    .toSorted((a, b) => Date.parse(a.recordedAt) - Date.parse(b.recordedAt));
  if (added.length === 0) return data;
  const impulses = [
    ...data.impulses,
    ...added.map(({ id, userId, place, amount, dayId, recordedAt }) => ({
      id,
      assigneeId: userId,
      place,
      amount,
      dayId,
      recordedAt,
      version: 1,
      exhibitId: null,
      itemId: null,
      imageId: null,
    })),
  ];
  return { ...data, impulses };
}

/** 読んだ突発購入に、この端末で付けた写真を足す。同期済みのものの扱いは applyImpulses と同じ。 */
export function applyPhotos<T extends Pick<LoadedEvent, "impulses" | "readAt">>(data: T, photos: PhotoEntry[]): T {
  const added = new Map(
    photos
      .filter(({ state, syncedAt = 0 }) => state === "waiting" || (state === "synced" && syncedAt >= data.readAt))
      .map(({ impulseId, imageId }) => [impulseId, imageId]),
  );
  if (added.size === 0) return data;
  return {
    ...data,
    impulses: data.impulses.map((impulse) => ({ ...impulse, imageId: added.get(impulse.id) ?? impulse.imageId })),
  };
}

/** 突発購入を、あれば写真と一緒に端末に記録する。サーバへは syncRecords が送る。 */
export async function addImpulse(
  { userId, eventId }: { userId: string; eventId: string },
  values: Pick<ImpulseInput, "place" | "amount" | "dayId">,
  photo?: Blob,
) {
  const id = crypto.randomUUID();
  // 端末内DBの処理の途中では、ほかの処理を待てないので、先に読んでおく。
  const data = await photo?.arrayBuffer();
  await db.transaction("rw", db.impulses, db.photos, db.images, async () => {
    await db.impulses.add({
      ...values,
      userId,
      eventId,
      id,
      recordedAt: new Date().toISOString(),
      state: "waiting",
    });
    if (!photo || !data) return;
    const imageId = crypto.randomUUID();
    await db.images.add({ userId, eventId, imageId, size: "full", type: photo.type, data });
    await db.photos.add({
      userId,
      eventId,
      impulseId: id,
      imageId,
      place: values.place,
      addedAt: Date.now(),
      state: "waiting",
    });
  });
}

export async function deletePhotos(photos: PhotoEntry[]) {
  await db.photos.bulkDelete(photos.map(({ userId, impulseId }) => [userId, impulseId]));
  await db.images.bulkDelete(photos.map(({ userId, imageId }) => [userId, imageId, "full"]));
}

/** 編集の画面で写真を替えたあとに呼ぶ。この端末で前に付けた写真で、上書きしないようにする。 */
export async function forgetPhoto(impulseId: string) {
  const userId = readCurrentUser()?.id;
  const photo = userId && (await db.photos.get([userId, impulseId]));
  if (photo) await deletePhotos([photo]);
}
