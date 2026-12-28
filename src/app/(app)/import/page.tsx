import type { Metadata } from "next";
import { BackLink } from "@/components/back-link";
import { SharedEvents } from "@/features/import/shared-events";

export const metadata: Metadata = { title: "取り込むイベントを選ぶ" };

/** Android の共有から開く画面。 */
export default function SharedImportPage() {
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-6 p-6 pt-2">
      <BackLink href="/">イベント一覧</BackLink>
      <h1 className="text-2xl font-bold">どのイベントに取り込みますか?</h1>
      <SharedEvents />
    </main>
  );
}
