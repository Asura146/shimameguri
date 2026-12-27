import type { Metadata } from "next";
import { Suspense } from "react";
import { EventBackLink } from "@/features/circles/circle-editor";
import { CircleList } from "@/features/circles/circle-list";

export const metadata: Metadata = { title: "サークル" };

export default function CirclesPage() {
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-4 p-6 pt-2">
      <Suspense fallback={<div className="min-h-11" />}>
        <EventBackLink />
      </Suspense>
      <h1 className="text-2xl font-bold">サークル</h1>
      <Suspense fallback={<p role="status">読み込んでいます…</p>}>
        <CircleList />
      </Suspense>
    </main>
  );
}
