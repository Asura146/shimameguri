import Link from "next/link";
import { OfflineStatus } from "@/components/offline-status";
import { AccountBar } from "@/features/auth/account-bar";
import { EventList } from "@/features/events/event-list";

export default function Home() {
  return (
    <>
      <AccountBar />
      <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-6 p-6">
        <h1 className="text-2xl font-bold">イベント</h1>
        <EventList />
        <Link href="/events/new" className="flex min-h-12 items-center justify-center rounded-xl bg-accent font-bold text-white">
          イベントを作る
        </Link>
        <div className="mt-auto text-sm">
          <OfflineStatus />
        </div>
      </main>
    </>
  );
}
