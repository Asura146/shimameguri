"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import { SubmitButton } from "@/components/form-parts";
import { buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { FieldError } from "@/components/ui/field";
import { useCurrentUser } from "@/features/auth/current-user";
import { LoadStatus } from "@/features/events/load-status";
import { discardLoaded, useLoad } from "@/features/events/use-load";
import { cn } from "@/lib/utils";
import { acceptInvite, type InvitePreview, loadGroup, loadGroups, loadInvite } from "./api";
import { EventSelect, type MyEvents, SharedNotice } from "./event-select";
import { forgetInvite, rememberInvite, useInviteToken } from "./pending-invite";

/** 招待リンクを開いた画面。ログインしていなければ、先にログインか新規登録をしてもらう。 */
export function InvitePage() {
  const token = useInviteToken();
  const user = useCurrentUser();
  if (token === undefined || user === undefined) return <p role="status">読み込んでいます…</p>;
  if (!token) return <Unusable />;
  if (!user) {
    return (
      <>
        <p>グループに招待されています。参加するには、ログインしてください。</p>
        <Link href="/signup" onClick={() => rememberInvite(token)} className={buttonVariants()}>
          はじめての方は新規登録
        </Link>
        <Link href="/login" onClick={() => rememberInvite(token)} className={cn(buttonVariants({ variant: "outline" }))}>
          登録済みの方はログイン
        </Link>
      </>
    );
  }
  return <Invited key={`${user.id}/${token}`} token={token} userName={user.name} />;
}

function Unusable() {
  return (
    <>
      <p>この招待リンクは使えません。期限が切れたか、取り消されています。招待した人に、新しいリンクを送ってもらってください。</p>
      <Link href="/" onClick={forgetInvite} className={buttonVariants()}>
        イベント一覧へ
      </Link>
    </>
  );
}

function Invited({ token, userName }: { token: string; userName: string }) {
  const { state, retry } = useLoad(loadInvite, token);
  if (state.status === "missing") return <Unusable />;
  if (state.status !== "ready") return <LoadStatus status={state.status} retry={retry} />;
  return <Join token={token} userName={userName} {...state.data} />;
}

function Join({ token, userName, invite, mine }: { token: string; userName: string; invite: InvitePreview; mine: MyEvents }) {
  const router = useRouter();
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const { groupId, name, members, joined } = invite;

  const accept = async (submit: FormEvent<HTMLFormElement>) => {
    submit.preventDefault();
    const eventId = String(new FormData(submit.currentTarget).get("eventId"));
    setError("");
    setSending(true);
    const result = await acceptInvite(token, eventId);
    if ("error" in result) {
      setSending(false);
      setError(
        result.status === 404
          ? "この招待リンクは使えなくなりました。招待した人に、新しいリンクを送ってもらってください"
          : result.error,
      );
      return;
    }
    forgetInvite();
    discardLoaded(loadGroups, loadGroup);
    router.replace(`/groups/${result.id}`);
  };

  return (
    <>
      <Card className="gap-1 px-4">
        <h2 className="text-xl font-bold break-words">{name}</h2>
        <p className="text-sm break-words">メンバー: {members.join("、")}</p>
      </Card>
      {joined ? (
        <>
          <p>このグループには、もう参加しています。</p>
          <Link href={`/groups/${groupId}`} replace onClick={forgetInvite} className={buttonVariants()}>
            グループを開く
          </Link>
        </>
      ) : mine.events.length === 0 ? (
        <>
          <p>参加するには、共有する自分のイベントが必要です。イベントを作ったあと、イベント一覧からこの招待に戻れます。</p>
          <Link href="/events/new" onClick={() => rememberInvite(token)} className={buttonVariants()}>
            イベントを作る
          </Link>
        </>
      ) : (
        <form method="post" onSubmit={accept} className="flex flex-col gap-5">
          <p className="break-words">「{userName}」として参加します。グループに共有するイベントを選んでください。</p>
          <EventSelect mine={mine} name="eventId" disabled={sending} />
          <SharedNotice />
          <FieldError>{error}</FieldError>
          <SubmitButton disabled={sending}>{sending ? "参加しています…" : "共有して参加する"}</SubmitButton>
        </form>
      )}
      {!joined && (
        <Link href="/" onClick={forgetInvite} className={buttonVariants({ variant: "link" })}>
          参加しない
        </Link>
      )}
    </>
  );
}
