"use client";

import { useEffect, useState } from "react";

/** Service Worker を登録し、新しい版が届いたら知らせる。 */
export function ServiceWorker() {
  const [waiting, setWaiting] = useState<ServiceWorker | null>(null);

  useEffect(() => {
    // 開発中は、古い画面が残って紛らわしいので使わない。
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    let registration: ServiceWorkerRegistration | undefined;
    let stopped = false;

    const showIfWaiting = () => {
      // 初めての登録では、使っている版がまだ無いので知らせない。
      if (!stopped && registration?.waiting && navigator.serviceWorker.controller) {
        setWaiting(registration.waiting);
      }
    };
    // ホーム画面から開いたアプリは閉じられずに残るので、表に出るたびに確かめる。
    const checkForUpdate = () => {
      if (document.visibilityState === "visible") registration?.update().catch(() => {});
    };

    navigator.serviceWorker
      .register("/sw.js", { updateViaCache: "none" })
      .then((result) => {
        registration = result;
        showIfWaiting();
        result.addEventListener("updatefound", () => {
          result.installing?.addEventListener("statechange", showIfWaiting);
        });
      })
      .catch(() => {
        // 圏外などで登録できなくても、画面はそのまま使える。次に開いたときにやり直す。
      });
    document.addEventListener("visibilitychange", checkForUpdate);
    return () => {
      stopped = true;
      document.removeEventListener("visibilitychange", checkForUpdate);
    };
  }, []);

  if (!waiting) return null;

  const update = () => {
    navigator.serviceWorker.addEventListener("controllerchange", () => location.reload(), { once: true });
    waiting.postMessage({ type: "SKIP_WAITING" });
  };

  return (
    <div
      role="status"
      className="fixed inset-x-4 bottom-[calc(1rem+env(safe-area-inset-bottom))] z-50 mx-auto flex max-w-md items-center justify-between gap-4 rounded-xl bg-foreground p-3 pl-4 text-background shadow-lg"
    >
      <span>新しい版があります</span>
      <button type="button" onClick={update} className="min-h-11 rounded-lg bg-background px-4 font-bold text-foreground">
        更新
      </button>
    </div>
  );
}
