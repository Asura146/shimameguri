import type { Metadata } from "next";
import { Suspense } from "react";
import { ErrandsBackLink, RequestErrand } from "@/features/errands/request-form";

export const metadata: Metadata = { title: "お使いを頼む" };

export default function RequestErrandPage() {
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-6 p-6 pt-2">
      <Suspense fallback={<div className="min-h-11" />}>
        <ErrandsBackLink />
      </Suspense>
      <h1 className="text-2xl font-bold">お使いを頼む</h1>
      <Suspense fallback={<p role="status">読み込んでいます…</p>}>
        <RequestErrand />
      </Suspense>
    </main>
  );
}
