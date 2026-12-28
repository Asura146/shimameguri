import type { Metadata } from "next";
import { Suspense } from "react";
import { EditMap } from "@/features/maps/map-editor";
import { MapBackLink } from "@/features/maps/map-form";

export const metadata: Metadata = { title: "マップを編集" };

export default function EditMapPage() {
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-6 p-6 pt-2">
      <Suspense fallback={<div className="min-h-11" />}>
        <MapBackLink />
      </Suspense>
      <h1 className="text-2xl font-bold">マップを編集</h1>
      <Suspense fallback={<p role="status">読み込んでいます…</p>}>
        <EditMap />
      </Suspense>
    </main>
  );
}
