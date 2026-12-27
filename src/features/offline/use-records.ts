"use client";

import { useLiveQuery } from "dexie-react-hooks";
import { useCurrentUser } from "@/features/auth/current-user";
import { circleKey, loadCircle, loadCircles } from "@/features/circles/api";
import { type State, useLoad } from "@/features/events/use-load";
import type { Purchase } from "@/features/purchases/api";
import { db, type RecordEntry } from "./db";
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

/** 端末での記録を読み終わるまで待ち、記録する前の内容が一瞬出るのを防ぐ。 */
function withRecords<T extends { purchases: Purchase[] }>(state: State<T>, records: RecordEntry[] | undefined): State<T> {
  if (state.status !== "ready") return state;
  if (!records) return { status: "loading" };
  return { ...state, data: { ...state.data, purchases: applyRecords(state.data.purchases, records) } };
}

/** イベントのサークルと購入。圏外では保存した内容を使い、この端末での記録を重ねる。 */
export function useCircles(eventId: string) {
  const { state, retry } = useLoad(loadCircles, eventId, readSavedCircles);
  return { state: withRecords(state, useRecords()), retry };
}

/** サークル1つと、その購入。使い方は useCircles と同じ。 */
export function useCircle(eventId: string, circleId: string) {
  const { state, retry } = useLoad(loadCircle, circleKey(eventId, circleId), readSavedCircle);
  return { state: withRecords(state, useRecords()), retry };
}
