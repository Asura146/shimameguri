"use client";

import Link from "next/link";
import { useSyncExternalStore } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useLoad } from "@/features/events/use-load";
import { cn } from "@/lib/utils";
import { loadGroups } from "./api";
import { hasPendingInvite, INVITE_PAGE } from "./pending-invite";

/** イベント一覧の下に置く、入っているグループ。 */
export function GroupList() {
  const { state, retry } = useLoad(loadGroups, undefined);
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-xl font-bold">グループ</h2>
      <PendingInvite />
      {state.status === "loading" && <p role="status">読み込んでいます…</p>}
      {(state.status === "failed" || state.status === "missing") && (
        <div className="flex items-center justify-between gap-4">
          <p>グループは、圏外では開けません。</p>
          <Button variant="link" size="inline" onClick={retry}>
            もう一度読み込む
          </Button>
        </div>
      )}
      {state.status === "ready" && (
        <>
          {state.data.length === 0 && <p>友達とグループを作ると、お互いの買い物リストやマップを見られます。</p>}
          <ul className="flex flex-col gap-3">
            {state.data.map(({ id, name, members, eventId }) => (
              <li key={id}>
                <Link href={`/groups/${id}`} className="block rounded-xl">
                  <Card className="gap-1 px-4">
                    <span className="font-bold break-words">{name}</span>
                    <span className="text-sm">{members}人</span>
                    {!eventId && <span className="text-sm text-destructive">共有するイベントを選び直してください</span>}
                  </Card>
                </Link>
              </li>
            ))}
          </ul>
          <Link href="/groups/new" className={cn(buttonVariants({ variant: "outline" }))}>
            グループを作る
          </Link>
        </>
      )}
    </section>
  );
}

/** 共有するイベントを作るために招待の画面を離れていたら、戻れるようにする。 */
function PendingInvite() {
  const pending = useSyncExternalStore(
    () => () => {},
    hasPendingInvite,
    () => false,
  );
  if (!pending) return null;
  return (
    <Alert className="flex items-center justify-between gap-4 py-1">
      <AlertDescription className="text-foreground">グループに招待されています</AlertDescription>
      <Link href={INVITE_PAGE} className={cn(buttonVariants({ variant: "link", size: "inline" }))}>
        招待を開く
      </Link>
    </Alert>
  );
}
