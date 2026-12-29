import type { Metadata } from "next";
import { InvitePage } from "@/features/groups/invite-page";

export const metadata: Metadata = { title: "グループへの招待" };

/** ログインしていない人も開くので、(app) の外に置く。 */
export default function Invite() {
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-6 p-6">
      <h1 className="text-2xl font-bold">グループへの招待</h1>
      <InvitePage />
    </main>
  );
}
