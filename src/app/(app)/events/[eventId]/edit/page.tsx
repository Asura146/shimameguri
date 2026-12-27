import type { Metadata } from "next";
import { Suspense } from "react";
import { EditBackLink, EditEvent } from "@/features/events/event-editor";

export const metadata: Metadata = { title: "イベントを編集" };

export default function EditEventPage() {
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-6 p-6 pt-2">
      <Suspense fallback={<div className="min-h-11" />}>
        <EditBackLink />
      </Suspense>
      <h1 className="text-2xl font-bold">イベントを編集</h1>
      <Suspense fallback={<p role="status">読み込んでいます…</p>}>
        <EditEvent />
      </Suspense>
    </main>
  );
}
