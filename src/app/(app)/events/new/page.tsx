import type { Metadata } from "next";
import { BackLink } from "@/components/back-link";
import { NewEvent } from "@/features/events/event-editor";

export const metadata: Metadata = { title: "イベントを作る" };

export default function NewEventPage() {
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-6 p-6 pt-2">
      <BackLink href="/">イベント一覧</BackLink>
      <h1 className="text-2xl font-bold">イベントを作る</h1>
      <NewEvent />
    </main>
  );
}
