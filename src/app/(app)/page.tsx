import Link from "next/link";
import { OfflineStatus } from "@/components/offline-status";
import { buttonVariants } from "@/components/ui/button";
import { AccountBar } from "@/features/auth/account-bar";
import { WaitingErrands } from "@/features/errands/waiting-errands";
import { EventList } from "@/features/events/event-list";
import { GroupList } from "@/features/groups/group-list";

export default function Home() {
  return (
    <>
      <AccountBar />
      <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-6 p-6">
        <h1 className="text-2xl font-bold">イベント</h1>
        <WaitingErrands />
        <EventList />
        <Link href="/events/new" className={buttonVariants()}>
          イベントを作る
        </Link>
        <GroupList />
        <div className="mt-auto text-sm">
          <OfflineStatus />
        </div>
      </main>
    </>
  );
}
