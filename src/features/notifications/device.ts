import { deleteSubscription, loadRegistration, saveSubscription } from "./api";

/**
 * この端末の通知の状態。
 * install は、iPhone でホーム画面に追加すると使えること。preparing は、Service Worker がまだ動いていないこと。
 * outdated は、「更新」を押すまで前の版の Service Worker が動いていること。
 */
export type DeviceState =
  | { status: "unsupported" | "install" | "preparing" | "outdated" | "denied" }
  | { status: "on" }
  | { status: "off"; publicKey: string };

/** iPad は、設定によって Mac と名乗る。 */
const isApplePhone = () =>
  /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.userAgent.includes("Macintosh") && navigator.maxTouchPoints > 1);

export async function loadDevice(): Promise<DeviceState> {
  if (!("serviceWorker" in navigator && "PushManager" in window && "Notification" in window)) {
    const isInstalled = window.matchMedia("(display-mode: standalone)").matches;
    return { status: isApplePhone() && !isInstalled ? "install" : "unsupported" };
  }
  if (Notification.permission === "denied") return { status: "denied" };
  const { publicKey, endpoint } = await loadRegistration();
  const worker = await navigator.serviceWorker.getRegistration();
  if (!worker?.active) return { status: "preparing" };
  // 画面だけが先に新しくなる。前の版は、オンにできても、届いた通知を出せないことがある。
  await worker.update().catch(() => {});
  if (worker.installing || worker.waiting) return { status: "outdated" };
  const subscription = await worker.pushManager.getSubscription();
  // 前にログインしていた人の登録が端末に残っていても、サーバに無ければ届かない。
  const isOn = Notification.permission === "granted" && subscription !== null && subscription.endpoint === endpoint;
  return isOn ? { status: "on" } : { status: "off", publicKey };
}

const FAILED = "通知をオンにできませんでした。電波のあるところで試してください";

/** ボタンを押したときに呼ぶ。失敗したときだけ、画面に出す文を返す。 */
export async function turnOn(publicKey: string): Promise<string | undefined> {
  try {
    // iPhone では、押した直後でないと許可を聞けない。ほかの処理より先に呼ぶ。
    const permission = await Notification.requestPermission();
    // 断ったときは、読み直した画面で案内する。
    if (permission === "denied") return undefined;
    if (permission !== "granted") return "通知が許可されていません。もう一度押して、許可を選んでください";
    const { pushManager } = await navigator.serviceWorker.ready;
    // 前の鍵や、前にログインしていた人のものが残っていると登録できないので、作り直す。
    await (await pushManager.getSubscription())?.unsubscribe();
    const subscription = await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: publicKey });
    const { endpoint, keys } = subscription.toJSON();
    if (!endpoint || !keys) return FAILED;
    const result = await saveSubscription({ endpoint, p256dh: keys.p256dh, auth: keys.auth });
    return "error" in result ? result.error : undefined;
  } catch {
    return FAILED;
  }
}

export async function turnOff(): Promise<string | undefined> {
  const failure = await deleteSubscription();
  if (failure) return failure;
  // サーバから消えていれば届かないので、端末の側で失敗しても構わない。
  const worker = await navigator.serviceWorker.getRegistration().catch(() => undefined);
  const subscription = await worker?.pushManager.getSubscription().catch(() => null);
  await subscription?.unsubscribe().catch(() => false);
  return undefined;
}
