import type { Metadata } from "next";
import { Suspense } from "react";
import { BackLink } from "@/components/back-link";
import { GroupPage } from "@/features/groups/group-page";

export const metadata: Metadata = { title: "グループ" };

export default function Group() {
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-6 p-6 pt-2">
      <BackLink href="/">イベント一覧</BackLink>
      <Suspense fallback={<p role="status">読み込んでいます…</p>}>
        <GroupPage />
      </Suspense>
    </main>
  );
}
