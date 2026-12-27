import { readCurrentUser } from "@/features/auth/current-user";
import { loadCircles } from "@/features/circles/api";
import { saveEvent } from "./saved-events";
import { saveImages } from "./saved-images";

/** 画面の保存(Service Worker)が終わるのを待つ時間。 */
const SHELL_TIMEOUT = 20_000;

/** 圏外で画面を開く準備ができているか。まだなら終わるまで待つ。 */
async function isShellReady() {
  // 開発中は Service Worker を使わない。
  if (process.env.NODE_ENV !== "production") return true;
  if (!("serviceWorker" in navigator)) return false;
  const timeout = new Promise<false>((resolve) => setTimeout(() => resolve(false), SHELL_TIMEOUT));
  return Promise.race([navigator.serviceWorker.ready.then(() => true), timeout]);
}

/** イベントを、画像も含めて端末に保存する。失敗したときだけ、画面に出す文を返す。 */
export async function downloadEvent(
  eventId: string,
  onImage: (done: number, total: number) => void,
): Promise<string | undefined> {
  const userId = readCurrentUser()?.id;
  if (!userId) return "ログインし直してください";
  const data = await loadCircles(eventId).catch(() => undefined);
  if (data === undefined) return "読み込めませんでした。電波のあるところで試してください";
  if (data === null) return "イベントが見つかりません。ほかの端末で消された可能性があります";
  try {
    await saveEvent(userId, data);
  } catch {
    return "この端末に保存できませんでした。空き容量を確かめてください";
  }
  // 容量が足りなくなっても、ブラウザに勝手に消されにくくする。断られても保存はできている。
  await navigator.storage?.persist?.().catch(() => false);
  const missing = await saveImages(userId, data, onImage);
  if (missing > 0) {
    return `リストは保存しましたが、画像 ${missing}枚を保存できませんでした。電波のあるところで、もう一度試してください。続くときは、端末の空き容量を確かめてください`;
  }
  if (!(await isShellReady())) {
    return "リストは保存しましたが、圏外で画面を開く準備が終わっていません。電波のあるところで、もう一度試してください";
  }
}
