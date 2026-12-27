import type { Metadata } from "next";
import { Suspense } from "react";
import { CirclePage } from "@/features/circles/circle-detail";
import { EventBackLink } from "@/features/circles/circle-editor";

export const metadata: Metadata = { title: "サークル" };

export default function CircleDetailPage() {
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-4 p-6 pt-2">
      <Suspense fallback={<div className="min-h-11" />}>
        <EventBackLink />
      </Suspense>
      <Suspense fallback={<p role="status">読み込んでいます…</p>}>
        <CirclePage />
      </Suspense>
    </main>
  );
}
