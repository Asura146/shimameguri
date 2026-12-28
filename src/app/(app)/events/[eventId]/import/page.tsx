import type { Metadata } from "next";
import { Suspense } from "react";
import { EventBackLink } from "@/features/circles/circle-editor";
import { ImportPage } from "@/features/import/import-page";

export const metadata: Metadata = { title: "お品書きを取り込む" };

export default function Page() {
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-6 p-6 pt-2">
      <Suspense fallback={<div className="min-h-11" />}>
        <EventBackLink />
      </Suspense>
      <h1 className="text-2xl font-bold">お品書きを取り込む</h1>
      <Suspense fallback={<p role="status">読み込んでいます…</p>}>
        <ImportPage />
      </Suspense>
    </main>
  );
}
