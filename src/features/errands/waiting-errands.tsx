"use client";

import Link from "next/link";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { buttonVariants } from "@/components/ui/button";
import { useLoad } from "@/features/events/use-load";
import { cn } from "@/lib/utils";
import { loadWaitingErrands } from "./api";

/** 最初の画面に出す、返事をしていないお使いの知らせ。圏外では何も出さない。 */
export function WaitingErrands() {
  const { state } = useLoad(loadWaitingErrands, undefined);
  if (state.status !== "ready") return null;
  return state.data.map(({ eventId, eventName, count }) => (
    <Alert key={eventId} className="flex items-center justify-between gap-4 py-1">
      <AlertDescription className="min-w-0 break-words text-foreground">
        「{eventName}」に、返事をしていないお使いが{count}件あります
      </AlertDescription>
      <Link href={`/events/${eventId}/errands`} className={cn(buttonVariants({ variant: "link", size: "inline" }), "shrink-0")}>
        開く
      </Link>
    </Alert>
  ));
}
