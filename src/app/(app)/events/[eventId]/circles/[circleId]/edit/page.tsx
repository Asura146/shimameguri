import type { Metadata } from "next";
import { Suspense } from "react";
import { CircleBackLink, EditCircle } from "@/features/circles/circle-editor";

export const metadata: Metadata = { title: "サークルを編集" };

export default function EditCirclePage() {
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-6 p-6 pt-2">
      <Suspense fallback={<div className="min-h-11" />}>
        <CircleBackLink />
      </Suspense>
      <h1 className="text-2xl font-bold">サークルを編集</h1>
      <Suspense fallback={<p role="status">読み込んでいます…</p>}>
        <EditCircle />
      </Suspense>
    </main>
  );
}
