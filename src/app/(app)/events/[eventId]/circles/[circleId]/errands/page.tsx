import type { Metadata } from "next";
import { Suspense } from "react";
import { CircleBackLink } from "@/features/circles/circle-editor";
import { RequestErrands } from "@/features/errands/batch-form";

export const metadata: Metadata = { title: "まとめてお使いを頼む" };

export default function RequestErrandsPage() {
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-6 p-6 pt-2">
      <Suspense fallback={<div className="min-h-11" />}>
        <CircleBackLink />
      </Suspense>
      <h1 className="text-2xl font-bold">まとめてお使いを頼む</h1>
      <Suspense fallback={<p role="status">読み込んでいます…</p>}>
        <RequestErrands />
      </Suspense>
    </main>
  );
}
