import type { Metadata } from "next";
import { Suspense } from "react";
import { SettlementsBackLink, SettlementsPage } from "@/features/settlements/settlements-page";

export const metadata: Metadata = { title: "精算" };

export default function Settlements() {
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-4 p-6 pt-2">
      <Suspense fallback={<div className="min-h-11" />}>
        <SettlementsBackLink />
      </Suspense>
      <h1 className="text-2xl font-bold">精算</h1>
      <Suspense fallback={<p role="status">読み込んでいます…</p>}>
        <SettlementsPage />
      </Suspense>
    </main>
  );
}
