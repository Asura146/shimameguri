import type { InferRequestType, InferResponseType } from "hono/client";
import { api, remove } from "@/lib/api-client";

const importsApi = api.events[":eventId"].imports;
const importApi = importsApi[":importId"];

export type Draft = InferResponseType<typeof importApi.$get, 200>;
export type DraftSummary = InferResponseType<typeof importsApi.$get, 200>[number];
export type ConfirmInput = InferRequestType<typeof importApi.confirm.$post>["json"];
type Confirmed = InferResponseType<typeof importApi.confirm.$post, 200>;

/** status は、サーバから断られたときだけ入る。 */
type Failure = { error: string; status?: number };

/** 直し方が分かる文をサーバが返すときは、それをそのまま画面に出す。 */
async function request<T>(send: () => Promise<{ ok: boolean; status: number; headers: Headers; json(): Promise<unknown> }>): Promise<T | Failure> {
  try {
    const res = await send();
    if (res.ok) return (await res.json()) as T;
    if (res.status === 401) return { error: "ログインが切れています。ログインし直してください", status: 401 };
    if (res.status < 500 && res.headers.get("Content-Type")?.includes("application/json")) {
      return { error: ((await res.json()) as { error: string }).error, status: res.status };
    }
    return { error: "取り込めませんでした。時間をおいて試してください", status: res.status };
  } catch {
    return { error: "通信できません。電波のあるところで試してください" };
  }
}

/** 同じ id で送り直しても、下書きは1つしかできない。 */
export const createDraft = (eventId: string, json: InferRequestType<typeof importsApi.$post>["json"]) =>
  request<Draft>(() => importsApi.$post({ param: { eventId }, json }));

export const readDraft = (eventId: string, importId: string) =>
  request<Draft>(() => importApi.$get({ param: { eventId, importId } }));

export const confirmDraft = (eventId: string, importId: string, json: ConfirmInput) =>
  request<Confirmed>(() => importApi.confirm.$post({ param: { eventId, importId }, json }));

export const deleteDraft = (eventId: string, importId: string) =>
  remove("下書き", () => importApi.$delete({ param: { eventId, importId } }));

/** 確定していない下書き。イベントが見つからなければ null。 */
export async function loadDrafts(eventId: string): Promise<DraftSummary[] | null> {
  const res = await importsApi.$get({ param: { eventId } });
  // メンバーかどうかの確認が返す 404 は、型には出てこない。
  if ((res.status as number) === 404) return null;
  if (!res.ok) throw new Error("下書きを読めない");
  return res.json();
}
