import type { InferRequestType, InferResponseType } from "hono/client";
import { loadEvent } from "@/features/events/api";
import { loadPurchases } from "@/features/purchases/api";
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

/** 一覧の画面に要るものをまとめて読む。イベントが見つからなければ null。 */
export async function loadCircles(eventId: string) {
  const [event, res, purchases] = await Promise.all([
    loadEvent(eventId),
    circlesApi.$get({ param: { eventId } }),
    loadPurchases(eventId),
  ]);
  if (!event || !purchases) return null;
  if (!res.ok) throw new Error("サークルの一覧を読めない");
  return { event, exhibits: await res.json(), purchases };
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
