import type { Metadata } from "next";
import { Suspense } from "react";
import { EventBackLink } from "@/features/circles/circle-editor";
import { PurchaseListPage } from "@/features/purchases/purchase-list";

export const metadata: Metadata = { title: "購入リスト" };

export default function PurchasesPage() {
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-4 p-6 pt-2">
      <Suspense fallback={<div className="min-h-11" />}>
        <EventBackLink />
      </Suspense>
      <h1 className="text-2xl font-bold">購入リスト</h1>
      <Suspense fallback={<p role="status">読み込んでいます…</p>}>
        <PurchaseListPage />
      </Suspense>
    </main>
  );
}
