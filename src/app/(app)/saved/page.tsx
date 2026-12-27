import { SavedPage } from "@/features/offline/saved-page";

/**
 * 圏外で、イベントの画面の代わりに Service Worker が返す画面。URL は開いたときのまま変わらない。
 * イベントごとに画面を保存すると、アプリの更新で古くなって開けなくなるので、1つで兼ねる。
 */
export default function Saved() {
  return <SavedPage />;
}
