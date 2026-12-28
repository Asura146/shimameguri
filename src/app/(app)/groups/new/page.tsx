import type { Metadata } from "next";
import { BackLink } from "@/components/back-link";
import { NewGroup } from "@/features/groups/new-group";

export const metadata: Metadata = { title: "グループを作る" };

export default function NewGroupPage() {
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-6 p-6 pt-2">
      <BackLink href="/">イベント一覧</BackLink>
      <h1 className="text-2xl font-bold">グループを作る</h1>
      <NewGroup />
    </main>
  );
}
