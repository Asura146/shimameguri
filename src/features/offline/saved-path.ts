const UUID = "[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}";
const PATTERN = new RegExp(`^/events/(${UUID})(?:/(today|purchases|impulse|map|errands)|/circles/(${UUID}))?/?$`, "i");

/** どのイベントのどの画面を開いても、圏外ではこの1つの画面を返す。 */
export const SAVED_PAGE = "/saved";

export type SavedPath = { eventId: string; circleId?: string; screen: "event" | "circle" | "today" | "purchases" | "impulse" | "map" | "errands" };

/** 圏外でも開ける、イベントの画面の URL を読む。ほかの画面なら null。Service Worker からも使う。 */
export function parseSavedPath(pathname: string): SavedPath | null {
  const match = PATTERN.exec(pathname);
  if (!match) return null;
  const [, eventId, list, circleId] = match;
  if (circleId) return { eventId, circleId, screen: "circle" };
  return { eventId, screen: (list?.toLowerCase() as "today" | "purchases" | "impulse" | "map" | "errands" | undefined) ?? "event" };
}
