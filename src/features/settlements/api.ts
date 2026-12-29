import type { InferResponseType } from "hono/client";
import { loadEvent } from "@/features/events/api";
import { syncRecords } from "@/features/offline/sync";
import { api, remove, save } from "@/lib/api-client";

const accountsApi = api.events[":eventId"].settlements;

/** 1人との立替。balance が正なら依頼者が渡し、負なら受託者が返す。 */
export type Account = InferResponseType<typeof accountsApi.$get, 200>[number];
export type Settlement = Account["settlements"][number];
export type PaymentChange = Account["changes"][number];

/** イベントの立替を読む。この端末で記録したばかりの支払額も入るよう、先に同期する。イベントが見つからなければ null。 */
export async function loadSettlements(eventId: string) {
  await syncRecords();
  const [event, res] = await Promise.all([loadEvent(eventId), accountsApi.$get({ param: { eventId } })]);
  if (!event || (res.status as number) === 404) return null;
  if (!res.ok) throw new Error("精算を読めない");
  return { event, accounts: await res.json() };
}

/** 画面に出している残りの金額を、精算済みにする。id は、押し直しても同じものを渡す。 */
export const settle = (id: string, { eventId, assigneeId, balance }: Account) =>
  save("精算", () => api.settlements.$post({ json: { id, eventId, assigneeId, balance } }));

export const cancelSettlement = (settlementId: string) =>
  remove("精算", () => api.settlements[":settlementId"].$delete({ param: { settlementId } }));
