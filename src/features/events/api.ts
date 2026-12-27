import type { InferRequestType, InferResponseType } from "hono/client";
import { api, remove, save } from "@/lib/api-client";
import { today } from "./format";

export type EventDetail = InferResponseType<(typeof api.events)[":eventId"]["$get"], 200>;
export type EventDay = EventDetail["days"][number];
export type EventSummary = InferResponseType<typeof api.events.$get, 200>[number];
type CreateInput = InferRequestType<typeof api.events.$post>["json"];
type UpdateInput = InferRequestType<(typeof api.events)[":eventId"]["$put"]>["json"];
/** 作成と編集で同じ、画面で入力する部分。 */
export type EventValues = Omit<CreateInput, "id">;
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

/** 応答が届かずにやり直すときは、同じ id で呼ぶ。前の送信で別の内容のまま作られていたら 409 になる。 */
export const createEvent = (json: CreateInput) => save("イベント", () => api.events.$post({ json }));

export const updateEvent = (eventId: string, json: UpdateInput) =>
  save("イベント", () => api.events[":eventId"].$put({ param: { eventId }, json }));

export const deleteEvent = (eventId: string) =>
  remove("イベント", () => api.events[":eventId"].$delete({ param: { eventId } }));
