"use client";

import { useSyncExternalStore } from "react";
import { buttonVariants } from "@/components/ui/button";
import { SavedParams } from "@/features/events/event-params";
import { parseSavedPath } from "./saved-path";
import { CircleScreen, ErrandsScreen, EventScreen, ImpulseScreen, MapScreen, PurchasesScreen, TodayScreen } from "./screens";

const SCREENS = { event: EventScreen, circle: CircleScreen, today: TodayScreen, purchases: PurchasesScreen, impulse: ImpulseScreen, map: MapScreen, errands: ErrandsScreen };

const subscribe = (onChange: () => void) => {
  window.addEventListener("popstate", onChange);
  return () => window.removeEventListener("popstate", onChange);
};

/** 開いた URL に合わせて、イベントの画面を出す。 */
export function SavedPage() {
  const pathname = useSyncExternalStore(
    subscribe,
    () => location.pathname,
    () => null,
  );
  if (pathname === null) return <p role="status" className="p-6">読み込んでいます…</p>;

  const path = parseSavedPath(pathname);
  if (!path) {
    return (
      <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-4 p-6">
        <p>イベントは、一覧から開いてください。</p>
        {/* 圏外では Link の画面切り替えに必要なデータを取れないので、ふつうのリンクで開き直す。 */}
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
        <a href="/" className={buttonVariants()}>
          最初の画面へ
        </a>
      </main>
    );
  }
  const Page = SCREENS[path.screen];
  return (
    <SavedParams value={{ eventId: path.eventId, circleId: path.circleId ?? "" }}>
      <Page />
    </SavedParams>
  );
}
