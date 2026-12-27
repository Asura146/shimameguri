"use client";

import { useSyncExternalStore } from "react";
import type { EventDay, EventDetail } from "./api";

const keyFor = (eventId: string) => `selected-day:${eventId}`;
const listeners = new Set<() => void>();

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
};

/** 選んだ開催日を端末に覚える。null は全日程。 */
export function selectDay(eventId: string, dayId: string | null) {
  if (dayId) localStorage.setItem(keyFor(eventId), dayId);
  else localStorage.removeItem(keyFor(eventId));
  listeners.forEach((listener) => listener());
}

/** 1日だけのイベントは、いつもその日。覚えた日が消されていたら全日程に戻す。 */
export function resolveDay(days: EventDay[], savedId: string | null): EventDay | null {
  if (days.length === 1) return days[0];
  return days.find((day) => day.id === savedId) ?? null;
}

/** 選んでいる開催日。null は全日程。どの画面でも同じ日になる。 */
export function useSelectedDay(event: EventDetail): EventDay | null {
  const savedId = useSyncExternalStore(
    subscribe,
    () => localStorage.getItem(keyFor(event.id)),
    () => null,
  );
  return resolveDay(event.days, savedId);
}
