import type { InferRequestType, InferResponseType } from "hono/client";
import { api, isRefused, remove, save } from "@/lib/api-client";

const eventApi = api.events[":eventId"];
const itemApi = eventApi.items[":itemId"];
const purchaseApi = eventApi.purchases[":purchaseId"];

/** 購入と、その頒布物。 */
export type Purchase = InferResponseType<typeof eventApi.purchases.$get, 200>[number];
/** 買うもの。自分の購入と、頼まれたお使いのどちらも入る。 */
export type Buying = Omit<Purchase, "assigneeId" | "updatedAt" | "errand" | "item"> & { item: Omit<Purchase["item"], "version"> };
type RecordInput = InferRequestType<typeof purchaseApi.$put>["json"];
/** 画面で記録する部分。 */
export type PurchaseRecord = Pick<RecordInput, "status" | "paidAmount">;
export type PurchaseState = Pick<Purchase, "status" | "paidAmount" | "recordedAt">;
type CreateInput = InferRequestType<typeof eventApi.items.$post>["json"];
type UpdateInput = InferRequestType<typeof itemApi.$put>["json"];
/** 登録と編集で同じ、画面で入力する部分。 */
export type ItemValues = Omit<UpdateInput, "version">;

/** イベントの購入をすべて読む。イベントが見つからなければ null。 */
export async function loadPurchases(eventId: string): Promise<Purchase[] | null> {
  const res = await eventApi.purchases.$get({ param: { eventId } });
  // 開いてよいかの確認が返す 404 は、型には出てこない。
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

/** rejected は、送り直しても通らないこと。failed は、通信できないかログインが切れていて、後で送り直せること。 */
export type Sent =
  | { result: "saved"; saved: PurchaseRecord & { recordedAt: string } }
  | { result: "rejected" }
  | { result: "failed" };

/** 端末での記録をサーバへ送る。saved は、サーバに残った内容。ほかの端末の記録のこともある。 */
export async function recordPurchase(eventId: string, purchaseId: string, json: RecordInput): Promise<Sent> {
  try {
    const res = await purchaseApi.$put({ param: { eventId, purchaseId }, json });
    if (res.ok) {
      const { status, paidAmount, recordedAt } = await res.json();
      return { result: "saved", saved: { status, paidAmount, recordedAt: recordedAt ?? json.recordedAt } };
    }
    return { result: isRefused(res) ? "rejected" : "failed" };
  } catch {
    return { result: "failed" };
  }
}
