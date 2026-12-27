import type { InferRequestType, InferResponseType } from "hono/client";
import { type EventDetail, loadEvent } from "@/features/events/api";
import { refreshSaved } from "@/features/offline/saved-events";
import { loadPurchases, type Purchase } from "@/features/purchases/api";
import { api, remove, save } from "@/lib/api-client";

const circlesApi = api.events[":eventId"].circles;
const circleApi = circlesApi[":circleId"];

/** 一覧の1件。開催日ごとの配置なので、2日出るサークルは2件になる。 */
export type ListedExhibit = InferResponseType<typeof circlesApi.$get, 200>[number];
export type CircleDetail = InferResponseType<typeof circleApi.$get, 200>;
type CreateInput = InferRequestType<typeof circlesApi.$post>["json"];
type UpdateInput = InferRequestType<typeof circleApi.$put>["json"];
/** 登録と編集で同じ、画面で入力する部分。 */
export type CircleValues = Omit<CreateInput, "id">;

export type LoadedEvent = { event: EventDetail; exhibits: ListedExhibit[]; purchases: Purchase[] };
/** サークルの画面に出す内容。保存した一覧からも作れるよう、編集にだけ使う version は除く。 */
export type CircleView = { event: EventDetail; circle: Omit<CircleDetail, "version">; purchases: Purchase[] };

/** 一覧の画面に要るものをまとめて読み、ダウンロード済みなら端末の内容も替える。イベントが見つからなければ null。 */
export async function loadCircles(eventId: string): Promise<LoadedEvent | null> {
  const [event, res, purchases] = await Promise.all([
    loadEvent(eventId),
    circlesApi.$get({ param: { eventId } }),
    loadPurchases(eventId),
  ]);
  // 端末への保存は待たない。失敗しても、画面には読んだ内容を出せる。
  const refresh = (data: LoadedEvent | null) => void refreshSaved(eventId, data).catch(() => {});
  if (!event || !purchases) {
    refresh(null);
    return null;
  }
  if (!res.ok) throw new Error("サークルの一覧を読めない");
  const data = { event, exhibits: await res.json(), purchases };
  refresh(data);
  return data;
}

/** useLoad に渡せるよう、2つの ID を1つの文字列にする。 */
export const circleKey = (eventId: string, circleId: string) => `${eventId}/${circleId}`;

/** 詳細と編集の画面に要るものをまとめて読む。イベントかサークルが見つからなければ null。 */
export async function loadCircle(key: string) {
  const [eventId, circleId] = key.split("/");
  const [event, res, purchases] = await Promise.all([
    loadEvent(eventId),
    circleApi.$get({ param: { eventId, circleId } }),
    loadPurchases(eventId),
  ]);
  if (!event || !purchases || res.status === 404) return null;
  if (!res.ok) throw new Error("サークルを読めない");
  const circle = await res.json();
  const exhibitIds = circle.exhibits.map(({ id }) => id);
  return { event, circle, purchases: purchases.filter(({ item }) => exhibitIds.includes(item.exhibitId)) };
}

export const createCircle = (eventId: string, json: CreateInput) =>
  save("サークル", () => circlesApi.$post({ param: { eventId }, json }));

export const updateCircle = (eventId: string, circleId: string, json: UpdateInput) =>
  save("サークル", () => circleApi.$put({ param: { eventId, circleId }, json }));

export const deleteCircle = (eventId: string, circleId: string) =>
  remove("サークル", () => circleApi.$delete({ param: { eventId, circleId } }));
