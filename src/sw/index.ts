/// <reference lib="webworker" />
// 端末側で動く Service Worker。`npm run build` の最後に public/sw.js へまとめる。
import { NavigationRoute, Route, Serwist, type PrecacheEntry } from "serwist";
import { parseSavedPath, SAVED_PAGE } from "@/features/offline/saved-path";
import { openData, openPage, TIMEOUT } from "./open-page";

/** 端末に保存するファイルの一覧。scripts/build-sw.mjs が埋め込む。 */
declare const PRECACHE: PrecacheEntry[];

const serwist = new Serwist({
  precacheEntries: PRECACHE,
  // 新しい版は、使っている人が「更新」を押すまで待たせる(SKIP_WAITING を受けて切り替わる)。
  skipWaiting: false,
  // 初めて開いたときから、開き直さなくてもオフラインの準備ができるようにする。
  clientsClaim: true,
});

// Serwist は保存した画面を先に出すので、その前に「通信できれば新しいもの」の処理を入れる。
// ここと保存の一覧に無いもの(API など)には手を出さない。応答も保存しない。
serwist.routes.get("GET")?.unshift(
  new NavigationRoute(
    ({ request, url }) =>
      openPage(url.pathname, {
        // イベントの画面は、どれも同じ1つの画面で代わりをする。データは端末内DBから出す。
        saved: (pathname) => serwist.matchPrecache(parseSavedPath(pathname) ? SAVED_PAGE : pathname),
        fromNetwork: () => fetch(request),
        timeout: TIMEOUT,
      }),
    { denylist: [/^\/api\//] },
  ),
  new Route(
    ({ request, url, sameOrigin }) =>
      sameOrigin && request.headers.get("RSC") === "1" && parseSavedPath(url.pathname) !== null,
    ({ request }) => openData(() => fetch(request), TIMEOUT),
  ),
);

serwist.addEventListeners();
