import { createECDH, hkdfSync } from "node:crypto";
import { sendNotification } from "web-push";

/** 通知を送る端末。端末の PushSubscription から受け取ったもの。 */
export type PushTarget = { endpoint: string; p256dh: string; auth: string };
/** gone は、端末で通知を切ったなどで、もう届かないこと。 */
export type SendPush = (target: PushTarget, payload: string) => Promise<"sent" | "gone">;

/** 送る側の連絡先。届けるサービスが、困ったときに見る。Apple は localhost を断るので、公開している URL にする。 */
const CONTACT = "https://github.com/Asura146/shimameguri";
/** 相手の端末が圏外のときに、届けるサービスに預けておく時間(秒)。 */
const KEEP_FOR = 24 * 60 * 60;
const TIMEOUT = 10_000;

let keys: { publicKey: string; privateKey: string } | undefined;

/**
 * 通知に署名する鍵。サーバの設定を増やさずに済むよう、ログインの署名鍵から決まった方法で作る。
 * ログインの署名鍵を変えると、この鍵も変わる。そのときは全員がログアウトされ、通知の登録も消えている。
 */
export function pushKeys() {
  if (keys) return keys;
  const secret = process.env.BETTER_AUTH_SECRET;
  if (!secret) throw new Error("BETTER_AUTH_SECRET が無い");
  const privateKey = Buffer.from(hkdfSync("sha256", secret, "", "shimameguri web push", 32));
  const curve = createECDH("prime256v1");
  curve.setPrivateKey(privateKey);
  keys = { publicKey: curve.getPublicKey("base64url"), privateKey: privateKey.toString("base64url") };
  return keys;
}

export const sendPush: SendPush = async ({ endpoint, p256dh, auth }, payload) => {
  try {
    await sendNotification({ endpoint, keys: { p256dh, auth } }, payload, {
      vapidDetails: { subject: CONTACT, ...pushKeys() },
      TTL: KEEP_FOR,
      urgency: "high",
      timeout: TIMEOUT,
    });
    return "sent";
  } catch (error) {
    const status = (error as { statusCode?: number }).statusCode;
    if (status === 404 || status === 410) return "gone";
    // 元のエラーには送り先の URL が入っている。知っていれば通知を送れる値なので、ログに残さない。
    throw new Error(`通知を送れない: ${status ?? (error as Error).message}`);
  }
};
