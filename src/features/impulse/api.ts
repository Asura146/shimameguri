import type { InferRequestType, InferResponseType } from "hono/client";
import { api, isRefused, remove, save } from "@/lib/api-client";

const impulsesApi = api.events[":eventId"].impulses;
const impulseApi = impulsesApi[":impulseId"];

/** 突発購入。リストに無く、その場で買ったもの。 */
export type Impulse = InferResponseType<typeof impulsesApi.$get, 200>[number];
export type ImpulseInput = InferRequestType<typeof impulsesApi.$post>["json"];
type UpdateInput = InferRequestType<typeof impulseApi.$put>["json"];

/** イベントの突発購入をすべて読む。イベントが見つからなければ null。 */
export async function loadImpulses(eventId: string): Promise<Impulse[] | null> {
  const res = await impulsesApi.$get({ param: { eventId } });
  // メンバーかどうかの確認が返す 404 は、型には出てこない。
  if ((res.status as number) === 404) return null;
  if (!res.ok) throw new Error("突発購入を読めない");
  return res.json();
}

/** 結果の意味は recordPurchase と同じ。 */
type Sent = { result: "saved"; saved: Impulse } | { result: "rejected" } | { result: "failed" };

/** 端末で記録した突発購入をサーバへ送る。同じ id で送り直しても、1件しかできない。 */
export async function sendImpulse(eventId: string, json: ImpulseInput): Promise<Sent> {
  try {
    const res = await impulsesApi.$post({ param: { eventId }, json });
    if (res.ok) return { result: "saved", saved: await res.json() };
    return { result: isRefused(res) ? "rejected" : "failed" };
  } catch {
    return { result: "failed" };
  }
}

export const updateImpulse = (eventId: string, impulseId: string, json: UpdateInput) =>
  save("突発購入", () => impulseApi.$put({ param: { eventId, impulseId }, json }));

export const deleteImpulse = (eventId: string, impulseId: string) =>
  remove("突発購入", () => impulseApi.$delete({ param: { eventId, impulseId } }));
