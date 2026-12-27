"use client";

import { useParams } from "next/navigation";
import { createContext, useContext } from "react";

type EventParams = { eventId: string; circleId: string };

/** 圏外用の画面(/saved)では、Next.js に URL の ID が伝わらないので、代わりにこれで渡す。 */
export const SavedParams = createContext<EventParams | null>(null);

/** URL にあるイベントとサークルの ID。圏外でも開く画面では、useParams ではなくこれを使う。 */
export function useEventParams(): EventParams {
  const params = useParams<EventParams>();
  return useContext(SavedParams) ?? params;
}
