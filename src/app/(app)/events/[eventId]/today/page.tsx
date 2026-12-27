import type { Metadata } from "next";
import { Suspense } from "react";
import { EventBackLink } from "@/features/circles/circle-editor";
import { TodayListPage } from "@/features/today/today-list";

export const metadata: Metadata = { title: "当日リスト" };

export default function TodayPage() {
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-4 p-6 pt-2">
      <Suspense fallback={<div className="min-h-11" />}>
        <EventBackLink />
      </Suspense>
      <h1 className="text-2xl font-bold">当日リスト</h1>
      <Suspense fallback={<p role="status">読み込んでいます…</p>}>
        <TodayListPage />
      </Suspense>
    </main>
  );
}
