import type { Metadata } from "next";
import { Suspense } from "react";
import { BackLink } from "@/components/back-link";
import { EventHome } from "@/features/events/event-home";

export const metadata: Metadata = { title: "イベント" };

export default function EventPage() {
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-4 p-6 pt-2">
      <BackLink href="/">イベント一覧</BackLink>
      <Suspense fallback={<p role="status">読み込んでいます…</p>}>
        <EventHome />
      </Suspense>
    </main>
  );
}
