import type { PushMessage } from "@/server/notifications";

/** 届いた通知を読む。読めなくても、何か出せるようにする。 */
export function readMessage(text: string | undefined): PushMessage {
  const fallback = { title: "しまめぐり", body: "お使いに動きがありました", url: "/", tag: "unknown" };
  try {
    return { ...fallback, ...JSON.parse(text ?? "{}") };
  } catch {
    return fallback;
  }
}

/** 通知を押したときに、その画面を開く。アプリが開いていれば、新しく開かずにそれを使う。 */
export async function openFromNotification(
  path: string,
  clients: Pick<Clients, "matchAll" | "openWindow">,
  origin: string,
) {
  const url = new URL(path, origin).href;
  const [client] = await clients.matchAll({ type: "window" });
  if (client) {
    try {
      await client.focus();
      if (await client.navigate(url)) return;
    } catch {
      // 裏で止められているなどで移れないときは、新しく開く。
    }
  }
  await clients.openWindow(url);
}
