import type { Metadata } from "next";
import { Suspense } from "react";
import { CircleBackLink } from "@/features/circles/circle-editor";
import { EditItem } from "@/features/purchases/item-editor";

export const metadata: Metadata = { title: "頒布物を編集" };

export default function EditItemPage() {
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-6 p-6 pt-2">
      <Suspense fallback={<div className="min-h-11" />}>
        <CircleBackLink />
      </Suspense>
      <h1 className="text-2xl font-bold">頒布物を編集</h1>
      <Suspense fallback={<p role="status">読み込んでいます…</p>}>
        <EditItem />
      </Suspense>
    </main>
  );
}
