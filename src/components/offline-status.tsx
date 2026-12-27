"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { useWaitingCount } from "@/features/offline/sync-status";

const subscribe = (onChange: () => void) => {
  window.addEventListener("online", onChange);
  window.addEventListener("offline", onChange);
  return () => {
    window.removeEventListener("online", onChange);
    window.removeEventListener("offline", onChange);
  };
};

/** 通信の状態と、圏外で開ける準備ができたか、同期待ちの記録の数を出す。 */
export function OfflineStatus() {
  const online = useSyncExternalStore(
    subscribe,
    () => navigator.onLine,
    () => true,
  );
  const waiting = useWaitingCount();
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let stopped = false;
    // 保存がすべて終わると ready になる。
    navigator.serviceWorker?.ready.then(() => {
      if (!stopped) setReady(true);
    });
    return () => {
      stopped = true;
    };
  }, []);

  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2">
      <dt>通信</dt>
      <dd className="font-bold">{online ? "あり" : "なし"}</dd>
      <dt>圏外で開く準備</dt>
      <dd className="font-bold">{ready ? "完了" : "まだ"}</dd>
      <dt>同期待ちの記録</dt>
      <dd className="font-bold">{waiting}件</dd>
    </dl>
  );
}
