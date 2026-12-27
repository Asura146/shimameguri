"use client";

import { useSyncExternalStore } from "react";

export type CurrentUser = { id: string; name: string };

const KEY = "current-user";
const listeners = new Set<() => void>();

/**
 * この端末でログインしている人。圏外でも画面を開けるように、端末に覚えておく。
 * 画面を出すかどうかにだけ使う。データを渡してよいかは、サーバが Cookie で決める。
 */
export function saveCurrentUser(user: CurrentUser | null) {
  if (user) localStorage.setItem(KEY, JSON.stringify({ id: user.id, name: user.name }));
  else localStorage.removeItem(KEY);
  listeners.forEach((listener) => listener());
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  // ほかのタブでのログイン・ログアウトにも合わせる。
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
};

export function parseUser(saved: string | null): CurrentUser | null {
  if (!saved) return null;
  try {
    const { id, name } = JSON.parse(saved);
    return typeof id === "string" && typeof name === "string" ? { id, name } : null;
  } catch {
    return null;
  }
}

/** 画面の外(同期や端末内DBの読み書き)で使う。 */
export const readCurrentUser = () => parseUser(localStorage.getItem(KEY));

/** undefined は「まだ分からない」(サーバで作った画面を、端末が受け取った直後)。null はログインしていない。 */
export function useCurrentUser(): CurrentUser | null | undefined {
  const saved = useSyncExternalStore(
    subscribe,
    () => localStorage.getItem(KEY),
    () => undefined,
  );
  return saved === undefined ? undefined : parseUser(saved);
}
