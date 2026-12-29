import type { InferRequestType } from "hono/client";
import { api, remove, save } from "@/lib/api-client";

const notificationsApi = api.notifications;

/** 登録に使う公開鍵と、この端末について登録されている送り先を読む。 */
export async function loadRegistration() {
  const res = await notificationsApi.$get();
  if (!res.ok) throw new Error("通知の設定を読めない");
  return res.json();
}

export const saveSubscription = (json: InferRequestType<typeof notificationsApi.$put>["json"]) =>
  save("通知", () => notificationsApi.$put({ json }));

export const deleteSubscription = () => remove("通知", () => notificationsApi.$delete());
