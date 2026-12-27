import type { InferRequestType, InferResponseType } from "hono/client";
import { api, remove, save } from "@/lib/api-client";

const eventApi = api.events[":eventId"];
const itemApi = eventApi.items[":itemId"];
const purchaseApi = eventApi.purchases[":purchaseId"];

/** 購入と、その頒布物。 */
export type Purchase = InferResponseType<typeof eventApi.purchases.$get, 200>[number];
export type PurchaseRecord = InferRequestType<typeof purchaseApi.$put>["json"];
type CreateInput = InferRequestType<typeof eventApi.items.$post>["json"];
type UpdateInput = InferRequestType<typeof itemApi.$put>["json"];
/** 登録と編集で同じ、画面で入力する部分。 */
export type ItemValues = Omit<UpdateInput, "version">;

/** イベントの購入をすべて読む。イベントが見つからなければ null。 */
export async function loadPurchases(eventId: string): Promise<Purchase[] | null> {
  const res = await eventApi.purchases.$get({ param: { eventId } });
  // メンバーかどうかの確認が返す 404 は、型には出てこない。
  if ((res.status as number) === 404) return null;
  if (!res.ok) throw new Error("購入を読めない");
  return res.json();
}

export const createItem = (eventId: string, json: CreateInput) =>
  save("頒布物", () => eventApi.items.$post({ param: { eventId }, json }));

export const updateItem = (eventId: string, itemId: string, json: UpdateInput) =>
  save("頒布物", () => itemApi.$put({ param: { eventId, itemId }, json }));

export const deleteItem = (eventId: string, itemId: string) =>
  remove("頒布物", () => itemApi.$delete({ param: { eventId, itemId } }));

export const recordPurchase = (eventId: string, purchaseId: string, json: PurchaseRecord) =>
  save("頒布物", () => purchaseApi.$put({ param: { eventId, purchaseId }, json }));
