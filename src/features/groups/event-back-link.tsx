"use client";

import { useEffect, useSyncExternalStore } from "react";
import { BackLink } from "@/components/back-link";

const KEY = "opened-group";
const listeners = new Set<() => void>();

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/**
 * イベントから戻る先として、最後に開いたグループをこのタブに覚える。イベント一覧では null を渡して忘れる。
 * 自分のイベントはどちらからも開けるので、イベントの中身だけでは戻る先が決まらない。
 */
export function useRememberGroup(groupId: string | null) {
  useEffect(() => {
    if (groupId) sessionStorage.setItem(KEY, groupId);
    else sessionStorage.removeItem(KEY);
    listeners.forEach((listener) => listener());
  }, [groupId]);
}

/** イベントの画面の上に出すリンク。グループから開いていたら、そのグループに戻る。 */
export function EventHomeBackLink() {
  const groupId = useSyncExternalStore(
    subscribe,
    () => sessionStorage.getItem(KEY),
    () => null,
  );
  return groupId ? <BackLink href={`/groups/${groupId}`}>グループ</BackLink> : <BackLink href="/">イベント一覧</BackLink>;
}
