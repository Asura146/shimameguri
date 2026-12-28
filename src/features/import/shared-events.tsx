"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { EventList } from "@/features/events/event-list";
import { loadEvents } from "@/features/events/api";
import { groupEvents } from "@/features/events/group-events";
import { useLoad } from "@/features/events/use-load";
import { readShared } from "./shared";

/** 共有で受け取ったものを、どのイベントに取り込むか選ぶ。これからのイベントが1つなら、すぐに移る。 */
export function SharedEvents() {
  const router = useRouter();
  const { state } = useLoad(loadEvents, undefined);
  const upcoming = state.status === "ready" ? groupEvents(state.data.events, state.data.today).upcoming : [];
  const only = upcoming.length === 1 ? upcoming[0].id : undefined;

  useEffect(() => {
    if (!only) return;
    let stopped = false;
    readShared()
      .then((shared) => {
        if (shared && !stopped) router.replace(`/events/${only}/import`);
      })
      .catch(() => {});
    return () => {
      stopped = true;
    };
  }, [only, router]);

  return <EventList hrefFor={(eventId) => `/events/${eventId}/import`} />;
}
