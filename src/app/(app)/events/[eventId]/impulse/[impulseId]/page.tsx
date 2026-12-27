import type { Metadata } from "next";
import { Suspense } from "react";
import { EditImpulse, ImpulseBackLink } from "@/features/impulse/impulse-editor";

export const metadata: Metadata = { title: "突発購入を編集" };

export default function EditImpulsePage() {
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-6 p-6 pt-2">
      <Suspense fallback={<div className="min-h-11" />}>
        <ImpulseBackLink />
      </Suspense>
      <h1 className="text-2xl font-bold">突発購入を編集</h1>
      <Suspense fallback={<p role="status">読み込んでいます…</p>}>
        <EditImpulse />
      </Suspense>
    </main>
  );
}
