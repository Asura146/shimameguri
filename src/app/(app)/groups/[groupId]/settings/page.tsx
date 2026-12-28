import type { Metadata } from "next";
import { Suspense } from "react";
import { GroupBackLink } from "@/features/groups/group-page";
import { GroupSettings } from "@/features/groups/group-settings";

export const metadata: Metadata = { title: "グループの設定" };

export default function Settings() {
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-6 p-6 pt-2">
      <Suspense fallback={<div className="min-h-11" />}>
        <GroupBackLink />
      </Suspense>
      <h1 className="text-2xl font-bold">グループの設定</h1>
      <Suspense fallback={<p role="status">読み込んでいます…</p>}>
        <GroupSettings />
      </Suspense>
    </main>
  );
}
