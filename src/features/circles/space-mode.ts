"use client";

import { useSyncExternalStore } from "react";

/** スペース番号の入れ方。text は1つの欄に文字で、pick はホールやブロックなどの項目ごとに入れる。 */
export type SpaceMode = "text" | "pick";

const KEY = "space-input-mode";
const listeners = new Set<() => void>();

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
};

/** 続けて登録するたびに選び直さなくて済むよう、端末に覚える。 */
export function saveSpaceMode(mode: SpaceMode) {
  localStorage.setItem(KEY, mode);
  listeners.forEach((listener) => listener());
}

export const useSpaceMode = (): SpaceMode =>
  useSyncExternalStore(
    subscribe,
    () => (localStorage.getItem(KEY) === "pick" ? "pick" : "text"),
    () => "text",
  );
