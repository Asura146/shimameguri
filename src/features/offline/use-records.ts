"use client";

import { useLiveQuery } from "dexie-react-hooks";
import { useCurrentUser } from "@/features/auth/current-user";
import { circleKey, type LoadedEvent, loadCircle, loadCircles } from "@/features/circles/api";
import { type State, useLoad } from "@/features/events/use-load";
import type { Purchase } from "@/features/purchases/api";
import { db, type ImpulseEntry, type PhotoEntry, type RecordEntry } from "./db";
import { applyImpulses, applyPhotos } from "./impulses";
import { applyRecords } from "./records";
import { readSavedCircle, readSavedCircles } from "./saved-events";

/** この端末での記録。変わるたびに描き直す。undefined はまだ読めていないこと。 */
export function useRecords(): RecordEntry[] | undefined {
  const userId = useCurrentUser()?.id;
  return useLiveQuery(
    // 端末内DBを使えなくても、画面は出せるようにする。
    async () => (userId ? db.records.where({ userId }).toArray().catch(() => []) : []),
    [userId],
  );
}

/** この端末で記録した突発購入。使い方は useRecords と同じ。 */
export function useImpulseEntries(): ImpulseEntry[] | undefined {
  const userId = useCurrentUser()?.id;
  return useLiveQuery(
    async () => (userId ? db.impulses.where({ userId }).toArray().catch(() => []) : []),
    [userId],
  );
}

/** この端末で付けた、突発購入の写真。使い方は useRecords と同じ。 */
export function usePhotoEntries(): PhotoEntry[] | undefined {
  const userId = useCurrentUser()?.id;
  return useLiveQuery(
    async () => (userId ? db.photos.where({ userId }).toArray().catch(() => []) : []),
    [userId],
  );
}

/** 端末での記録を読み終わるまで待ち、記録する前の内容が一瞬出るのを防ぐ。 */
function withRecords<T extends { purchases: Purchase[] }>(state: State<T>, records: RecordEntry[] | undefined): State<T> {
  if (state.status !== "ready") return state;
  if (!records) return { status: "loading" };
  return { ...state, data: { ...state.data, purchases: applyRecords(state.data.purchases, records) } };
}

/** イベントのサークルと購入。圏外では保存した内容を使い、この端末での記録を重ねる。 */
export function useCircles(eventId: string): { state: State<LoadedEvent>; retry: () => void } {
  const { state, retry } = useLoad(loadCircles, eventId, readSavedCircles);
  const records = useRecords();
  const shown = withRecords(state, records);
  const entries = useImpulseEntries();
  const photos = usePhotoEntries();
  if (shown.status !== "ready") return { state: shown, retry };
  if (!entries || !photos || !records) return { state: { status: "loading" }, retry };
  const inEvent = entries.filter((entry) => entry.eventId === eventId);
  const data = { ...shown.data, errands: applyRecords(shown.data.errands, records) };
  return { state: { ...shown, data: applyPhotos(applyImpulses(data, inEvent), photos) }, retry };
}

/** サークル1つと、その購入。使い方は useCircles と同じ。 */
export function useCircle(eventId: string, circleId: string) {
  const { state, retry } = useLoad(loadCircle, circleKey(eventId, circleId), readSavedCircle);
  return { state: withRecords(state, useRecords()), retry };
}
