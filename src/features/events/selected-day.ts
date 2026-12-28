"use client";

import { useSyncExternalStore } from "react";
import type { EventDay, EventDetail } from "./api";
import { today } from "./format";

const keyFor = (eventId: string) => `selected-day:${eventId}`;
const listeners = new Set<() => void>();

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  // 開いたまま日付が変わっていたら、アプリが表に出たときにその日へ切り替える。
  document.addEventListener("visibilitychange", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
    document.removeEventListener("visibilitychange", listener);
  };
};

/** 選んだ開催日を、選んだ日付と一緒に端末に覚える。null は全日程。 */
export function selectDay(eventId: string, dayId: string | null) {
  localStorage.setItem(keyFor(eventId), `${today()}/${dayId ?? ""}`);
  listeners.forEach((listener) => listener());
}

/** イベントを削除したあとに呼ぶ。 */
export function forgetDay(eventId: string) {
  localStorage.removeItem(keyFor(eventId));
  listeners.forEach((listener) => listener());
}

/**
 * 開催日の当日は、その日のうちに選び直していなければ、当日を選ぶ。
 * saved は selectDay で覚えたもの。1日だけのイベントは、いつもその日。覚えた日が消されていたら全日程に戻す。
 */
export function resolveDay(days: EventDay[], saved: string | null, date: string): EventDay | null {
  if (days.length === 1) return days[0];
  // 日付の無いものは、日付を付ける前の版で覚えたもの。
  const [savedOn, savedId] = saved?.includes("/") ? saved.split("/") : ["", saved];
  const current = days.find((day) => day.date === date);
  if (current && savedOn !== date) return current;
  return days.find((day) => day.id === savedId) ?? null;
}

/** 選んでいる開催日。null は全日程。どの画面でも同じ日になる。 */
export function useSelectedDay(event: EventDetail): EventDay | null {
  const dayId = useSyncExternalStore(
    subscribe,
    () => resolveDay(event.days, localStorage.getItem(keyFor(event.id)), today())?.id,
    () => undefined,
  );
  return event.days.find(({ id }) => id === dayId) ?? null;
}

/** 次に開く画面で、その開催日のものが必ず出るようにする関数を返す。全日程を選んでいれば、そのままにする。 */
export function useShowDay(event: EventDetail) {
  const selected = useSelectedDay(event);
  return (dayId: string | null) => {
    if (selected && dayId && selected.id !== dayId) selectDay(event.id, dayId);
  };
}
