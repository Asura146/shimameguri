import type { InferRequestType, InferResponseType } from "hono/client";
import type { PurchaseRecord, Sent } from "@/features/purchases/api";
import { api, isRefused, remove, save } from "@/lib/api-client";

const eventApi = api.events[":eventId"];
const requestedApi = eventApi.errands[":errandId"];
const candidatesApi = eventApi.purchases[":purchaseId"].candidates;
const errandApi = api.errands[":errandId"];

/** 頼まれたお使いと、その購入。id はお使いのもので、記録もこの id で送る。 */
export type Errand = InferResponseType<typeof eventApi.errands.$get, 200>[number];
export type Candidate = InferResponseType<typeof candidatesApi.$get, 200>[number];
type RequestInput = InferRequestType<typeof eventApi.errands.$post>["json"];
type BatchInput = InferRequestType<typeof eventApi.errands.batch.$post>["json"];
type ChangeInput = InferRequestType<typeof requestedApi.$put>["json"];
type RecordInput = InferRequestType<typeof errandApi.record.$put>["json"];
/** 依頼と変更で同じ、画面で入力する部分。 */
export type ErrandTerms = Omit<ChangeInput, "version">;

/** イベントに届いたお使いを読む。イベントが見つからなければ null。 */
export async function loadErrands(eventId: string): Promise<Errand[] | null> {
  const res = await eventApi.errands.$get({ param: { eventId } });
  if ((res.status as number) === 404) return null;
  if (!res.ok) throw new Error("お使いを読めない");
  return res.json();
}

/** 頼む相手の候補を、勧める順に読む。購入が見つからなければ null。 */
export async function loadCandidates(eventId: string, purchaseId: string): Promise<Candidate[] | null> {
  const res = await candidatesApi.$get({ param: { eventId, purchaseId } });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error("お使いの候補を読めない");
  return res.json();
}

/** 返事をしていないお使いの数を、イベントごとに読む。 */
export async function loadWaitingErrands() {
  const res = await api.errands.waiting.$get();
  if (!res.ok) throw new Error("お使いを読めない");
  return res.json();
}

export const requestErrand = (eventId: string, json: RequestInput) =>
  save("お使い", () => eventApi.errands.$post({ param: { eventId }, json }));

/** まとめて頼む。1つでも頼めなければ、どれも頼まない。 */
export const requestErrands = (eventId: string, json: BatchInput) =>
  save("お使い", () => eventApi.errands.batch.$post({ param: { eventId }, json }));

export const changeErrand = (eventId: string, errandId: string, json: ChangeInput) =>
  save("お使い", () => requestedApi.$put({ param: { eventId, errandId }, json }));

export const cancelErrand = (eventId: string, errandId: string) =>
  remove("お使い", () => requestedApi.$delete({ param: { eventId, errandId } }));

/** version は、画面に出している内容のもの。 */
export const answerErrand = (errandId: string, accept: boolean, version: number) =>
  save("お使い", () => errandApi.answer.$put({ param: { errandId }, json: { accept, version } }));

/** まとめて承諾する。1つでも内容が変わっていたら、どれも承諾しない。 */
export const acceptErrands = (errands: Pick<Errand, "id" | "version">[]) =>
  save("お使い", () =>
    api.errands.accept.$put({ json: { errands: errands.map(({ id, version }) => ({ id, version })) } }),
  );

export const handOver = (errandId: string, handedOver: boolean) =>
  save("お使い", () => errandApi.handover.$put({ param: { errandId }, json: { handedOver } }));

/** 端末での記録をサーバへ送る。結果の意味は recordPurchase と同じ。 */
export async function recordErrand(errandId: string, json: RecordInput): Promise<Sent> {
  try {
    const res = await errandApi.record.$put({ param: { errandId }, json });
    if (!res.ok) return { result: isRefused(res) ? "rejected" : "failed" };
    const { status, paidAmount, recordedAt } = await res.json();
    const saved: PurchaseRecord = { status, paidAmount };
    return { result: "saved", saved: { ...saved, recordedAt: recordedAt ?? json.recordedAt } };
  } catch {
    return { result: "failed" };
  }
}
