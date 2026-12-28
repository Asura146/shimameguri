import type { InferRequestType, InferResponseType } from "hono/client";
import { api, remove, save } from "@/lib/api-client";

const mapsApi = api.events[":eventId"].maps;
const pinApi = api.events[":eventId"].pins[":pageId"][":exhibitId"];

/** 会場マップと、そのページとピン。 */
export type VenueMap = InferResponseType<typeof mapsApi.$get, 200>[number];
export type MapPage = VenueMap["pages"][number];
export type Position = InferRequestType<typeof pinApi.$put>["json"];
type UpdateInput = InferRequestType<(typeof mapsApi)[":mapId"]["$put"]>["json"];
type CreateInput = InferRequestType<typeof mapsApi.$post>["json"];

/** イベントのマップをすべて読む。イベントが見つからなければ null。 */
export async function loadMaps(eventId: string): Promise<VenueMap[] | null> {
  const res = await mapsApi.$get({ param: { eventId } });
  // メンバーかどうかの確認が返す 404 は、型には出てこない。
  if ((res.status as number) === 404) return null;
  if (!res.ok) throw new Error("マップを読めない");
  return res.json();
}

/** ページの画像は、このあと uploadImage(kind は map)で送る。 */
export const createMap = (eventId: string, json: CreateInput) =>
  save("マップ", () => mapsApi.$post({ param: { eventId }, json }));

export const updateMap = (eventId: string, mapId: string, json: UpdateInput) =>
  save("マップ", () => mapsApi[":mapId"].$put({ param: { eventId, mapId }, json }));

export const deleteMap = (eventId: string, mapId: string) =>
  remove("マップ", () => mapsApi[":mapId"].$delete({ param: { eventId, mapId } }));

/** ピンを置く。同じページに置いてあれば動かす。 */
export const putPin = (eventId: string, pageId: string, exhibitId: string, json: Position) =>
  save("マップかサークル", () => pinApi.$put({ param: { eventId, pageId, exhibitId }, json }));

export const deletePin = (eventId: string, pageId: string, exhibitId: string) =>
  remove("ピン", () => pinApi.$delete({ param: { eventId, pageId, exhibitId } }));
