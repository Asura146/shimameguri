"use client";

import { useEffect, useSyncExternalStore } from "react";
import { BackLink } from "@/components/back-link";
import { useEventParams } from "@/features/events/event-params";

const KEY = "opened-group";
/** グループを開いたあとに、イベントの画面も開いたか。 */
const VIA_EVENT = "opened-event";
const listeners = new Set<() => void>();

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

const notify = () => listeners.forEach((listener) => listener());

/**
 * イベントから戻る先として、最後に開いたグループをこのタブに覚える。イベント一覧では null を渡して忘れる。
 * 自分のイベントはどちらからも開けるので、イベントの中身だけでは戻る先が決まらない。
 */
export function useRememberGroup(groupId: string | null) {
  useEffect(() => {
    if (groupId) sessionStorage.setItem(KEY, groupId);
    else sessionStorage.removeItem(KEY);
    sessionStorage.removeItem(VIA_EVENT);
    notify();
  }, [groupId]);
}

/** イベントの画面の上に出すリンク。グループから開いていたら、そのグループに戻る。 */
export function EventHomeBackLink() {
  const groupId = useSyncExternalStore(
    subscribe,
    () => sessionStorage.getItem(KEY),
    () => null,
  );
  useEffect(() => {
    sessionStorage.setItem(VIA_EVENT, "1");
    notify();
  }, []);
  return groupId ? <BackLink href={`/groups/${groupId}`}>グループ</BackLink> : <BackLink href="/">イベント一覧</BackLink>;
}

/** マップやサークルなど、イベントの下の画面の上に出すリンク。グループから直接開いていたら、そのグループに戻る。 */
export function EventChildBackLink() {
  const { eventId } = useEventParams();
  const groupId = useSyncExternalStore(
    subscribe,
    () => (sessionStorage.getItem(VIA_EVENT) ? null : sessionStorage.getItem(KEY)),
    () => null,
  );
  return groupId ? (
    <BackLink href={`/groups/${groupId}`}>グループ</BackLink>
  ) : (
    <BackLink href={`/events/${eventId}`}>イベント</BackLink>
  );
}
