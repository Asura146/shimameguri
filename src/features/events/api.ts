import { hc, type InferRequestType, type InferResponseType } from "hono/client";
import type { AppType } from "@/server/app";
import { today } from "./format";

const { api } = hc<AppType>("/");

export type EventDetail = InferResponseType<(typeof api.events)[":eventId"]["$get"], 200>;
export type EventDay = EventDetail["days"][number];
export type EventSummary = InferResponseType<typeof api.events.$get, 200>[number];
export type EventInput = InferRequestType<typeof api.events.$post>["json"];
export type EventTemplate = InferResponseType<(typeof api)["event-templates"]["$get"], 200>[number];

/** 読み込みの関数は、見つからなければ null を返し、それ以外の失敗では例外を投げる。 */
export async function loadEvents() {
  const res = await api.events.$get();
  if (!res.ok) throw new Error(`イベントの一覧を読めない: ${res.status}`);
  return { events: await res.json(), today: today() };
}

export async function loadEvent(eventId: string): Promise<EventDetail | null> {
  const res = await api.events[":eventId"].$get({ param: { eventId } });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`イベントを読めない: ${res.status}`);
  return res.json();
}

export async function loadTemplates(): Promise<EventTemplate[]> {
  const res = await api["event-templates"].$get();
  if (!res.ok) throw new Error(`テンプレートを読めない: ${res.status}`);
  return res.json();
}

/** 編集画面に要るものをまとめて読む。 */
export async function loadEventForEdit(eventId: string) {
  const [event, templates] = await Promise.all([loadEvent(eventId), loadTemplates()]);
  return event && { event, templates };
}

const SAVE_ERRORS: Record<number, string> = {
  400: "入力した内容を確かめてください",
  401: "ログインが切れています。ログインし直してください",
  404: "イベントが見つかりません。ほかの端末で消された可能性があります",
  409: "開催日がほかの端末で変わっています。画面を開き直してください",
};
const OFFLINE = "通信できません。電波のあるところで試してください";
const errorFor = (status: number, action: string) =>
  SAVE_ERRORS[status] ?? `${action}できませんでした。時間をおいて試してください`;

/** eventId が無ければ新しく作る。 */
export async function saveEvent(json: EventInput, eventId?: string): Promise<{ id: string } | { error: string }> {
  try {
    const res = eventId
      ? await api.events[":eventId"].$put({ param: { eventId }, json })
      : await api.events.$post({ json });
    return res.ok ? await res.json() : { error: errorFor(res.status, "保存") };
  } catch {
    return { error: OFFLINE };
  }
}

/** 失敗したときだけ、画面に出す文を返す。すでに消えていたら成功とみなす。 */
export async function deleteEvent(eventId: string): Promise<string | undefined> {
  try {
    const res = await api.events[":eventId"].$delete({ param: { eventId } });
    // 404 はメンバーかどうかの確認が返すので、型には出てこない。
    const status: number = res.status;
    return res.ok || status === 404 ? undefined : errorFor(status, "削除");
  } catch {
    return OFFLINE;
  }
}
