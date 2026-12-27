import type { LoadedEvent } from "@/features/circles/api";
import type { ImpulseInput } from "@/features/impulse/api";
import { db, type ImpulseEntry } from "./db";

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
    })),
  ];
  return { ...data, impulses };
}

/** 突発購入を端末に記録する。サーバへは syncRecords が送る。 */
export async function addImpulse(
  { userId, eventId }: { userId: string; eventId: string },
  values: Pick<ImpulseInput, "place" | "amount" | "dayId">,
) {
  await db.impulses.add({
    ...values,
    userId,
    eventId,
    id: crypto.randomUUID(),
    recordedAt: new Date().toISOString(),
    state: "waiting",
  });
}
