import { useSyncExternalStore } from "react";

export const INVITE_PAGE = "/invite";
const KEY = "pending-invite";

/** 招待リンク。token は # の後ろに置き、サーバや途中の記録に残らないようにする。 */
export const inviteUrl = (origin: string, token: string) => `${origin}${INVITE_PAGE}#${token}`;

/** ログインや新規登録、イベントの作成に移る前に呼ぶ。済んだら招待の画面に戻れるよう、このタブにだけ覚えておく。 */
export const rememberInvite = (token: string) => sessionStorage.setItem(KEY, token);
export const forgetInvite = () => sessionStorage.removeItem(KEY);

export const hasPendingInvite = () => sessionStorage.getItem(KEY) !== null;

/** ログインしたあとに開く画面。 */
export const pageAfterLogin = () => (hasPendingInvite() ? INVITE_PAGE : "/");

const subscribe = (listener: () => void) => {
  window.addEventListener("hashchange", listener);
  return () => window.removeEventListener("hashchange", listener);
};

/** 開いたリンクの token。無ければ空。undefined は、まだ分からないこと。 */
export const useInviteToken = () =>
  useSyncExternalStore(
    subscribe,
    () => location.hash.slice(1) || (sessionStorage.getItem(KEY) ?? ""),
    () => undefined,
  );
