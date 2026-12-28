"use client";

import { useParams } from "next/navigation";
import { type FormEvent, useState } from "react";
import { DeleteButton } from "@/components/delete-button";
import { SelectField, SubmitButton, TextField } from "@/components/form-parts";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { FieldError } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelectOption } from "@/components/ui/native-select";
import { useSending } from "@/components/use-sending";
import { useCurrentUser } from "@/features/auth/current-user";
import { LoadStatus, StaleNotice } from "@/features/events/load-status";
import { discardLoaded, useLoad } from "@/features/events/use-load";
import { GROUP_NAME_MAX, INVITE_DAYS, INVITES_MAX } from "@/server/group-rules";
import {
  createInvite,
  deleteGroup,
  deleteInvite,
  type GroupDetail,
  type GroupMember,
  type Invite,
  loadGroup,
  loadGroupSettings,
  loadGroups,
  removeMember,
  renameGroup,
  shareEvent,
} from "./api";
import { EventSelect, type MyEvents, SharedNotice } from "./event-select";
import { inviteUrl } from "./pending-invite";

/** 送信中かどうかと、失敗したときの文。成功したら done を呼ぶ。 */
function useAction() {
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const run = async (action: () => Promise<{ id: string } | { error: string } | string | undefined>, done: () => void) => {
    setError("");
    setSending(true);
    const result = await action();
    setSending(false);
    const failure = typeof result === "object" ? ("error" in result ? result.error : undefined) : result;
    if (failure) setError(failure);
    else done();
  };
  return { sending, error, run };
}

export function GroupSettings() {
  const { groupId } = useParams<{ groupId: string }>();
  const me = useCurrentUser()?.id;
  const { state, retry } = useLoad(loadGroupSettings, groupId);
  if (state.status !== "ready") return <LoadStatus status={state.status} retry={retry} target="グループ" />;
  const { group, mine, invites } = state.data;
  const reload = () => {
    discardLoaded(loadGroup, loadGroups);
    retry();
  };
  const others = group.members.filter(({ userId }) => userId !== me);
  return (
    <>
      {state.stale && <StaleNotice retry={retry} />}
      {group.isOwner && <Invites groupId={group.id} invites={invites} reload={reload} />}
      <Share group={group} mine={mine} current={group.members.find(({ userId }) => userId === me)?.event?.id} reload={reload} />
      {group.isOwner && <Rename group={group} reload={reload} />}
      {group.isOwner && others.length > 0 && (
        <section className="flex flex-col gap-3">
          <h2 className="text-xl font-bold">メンバー</h2>
          <ul className="flex flex-col gap-3">
            {others.map((member) => (
              <li key={member.userId}>
                <MemberCard groupId={group.id} member={member} reload={reload} />
              </li>
            ))}
          </ul>
        </section>
      )}
      <Leave group={group} userId={me ?? ""} />
    </>
  );
}

/** 共有する自分のイベントを替える。 */
function Share({
  group,
  mine,
  current,
  reload,
}: {
  group: GroupDetail;
  mine: MyEvents;
  current: string | undefined;
  reload: () => void;
}) {
  const { sending, error, run } = useAction();
  const save = (submit: FormEvent<HTMLFormElement>) => {
    submit.preventDefault();
    const eventId = String(new FormData(submit.currentTarget).get("eventId"));
    void run(() => shareEvent(group.id, eventId), reload);
  };
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-xl font-bold">自分が共有するイベント</h2>
      {mine.events.length === 0 ? (
        <p>共有できるイベントがありません。先に、イベントを作ってください。</p>
      ) : (
        // 保存した内容が変わったら、選択欄もそれに作り直す。
        <form key={current} method="post" onSubmit={save} className="flex flex-col gap-3">
          {!current && <p>いまは何も共有していません。</p>}
          <EventSelect mine={mine} name="eventId" defaultValue={current} disabled={sending} />
          <SharedNotice />
          <FieldError>{error}</FieldError>
          <SubmitButton variant="outline" disabled={sending}>
            このイベントを共有する
          </SubmitButton>
        </form>
      )}
    </section>
  );
}

function Rename({ group, reload }: { group: GroupDetail; reload: () => void }) {
  const { sending, error, run } = useAction();
  const save = (submit: FormEvent<HTMLFormElement>) => {
    submit.preventDefault();
    const name = String(new FormData(submit.currentTarget).get("name")).trim();
    if (name) void run(() => renameGroup(group.id, name), reload);
  };
  return (
    <form method="post" onSubmit={save} className="flex flex-col gap-3">
      <TextField label="グループの名前" name="name" defaultValue={group.name} maxLength={GROUP_NAME_MAX} autoComplete="off" required />
      <FieldError>{error}</FieldError>
      <SubmitButton variant="outline" disabled={sending}>
        名前を保存する
      </SubmitButton>
    </form>
  );
}

function MemberCard({ groupId, member, reload }: { groupId: string; member: GroupMember; reload: () => void }) {
  const { sending, error, run } = useAction();
  return (
    <Card className="gap-2 px-4">
      <p className="font-bold break-words">{member.name}</p>
      <DeleteButton
        title={`「${member.name}」をグループから外しますか?`}
        description="お互いのリストを見られなくなります。それぞれのイベントは残ります。招待リンクが残っていると、また参加できます。"
        action="外す"
        disabled={sending}
        onDelete={() => void run(() => removeMember(groupId, member.userId), reload)}
      >
        グループから外す
      </DeleteButton>
      <FieldError>{error}</FieldError>
    </Card>
  );
}

/** 作った人はグループを消し、ほかの人は抜ける。 */
function Leave({ group, userId }: { group: GroupDetail; userId: string }) {
  const { sending, setSending, leave } = useSending();
  const [error, setError] = useState("");
  const quit = async () => {
    setError("");
    setSending(true);
    const failure = group.isOwner ? await deleteGroup(group.id) : await removeMember(group.id, userId);
    if (failure) {
      setSending(false);
      setError(failure);
      return;
    }
    discardLoaded(loadGroup, loadGroupSettings, loadGroups);
    leave("/");
  };
  return (
    <section className="flex flex-col gap-2">
      <DeleteButton
        title={group.isOwner ? `「${group.name}」を削除しますか?` : `「${group.name}」から抜けますか?`}
        description={`${group.isOwner ? "全員が" : ""}お互いのリストを見られなくなります。それぞれのイベントは残ります。`}
        action={group.isOwner ? "削除する" : "抜ける"}
        disabled={sending}
        onDelete={quit}
      >
        {group.isOwner ? "このグループを削除" : "このグループから抜ける"}
      </DeleteButton>
      <FieldError>{error}</FieldError>
    </section>
  );
}

function Invites({ groupId, invites, reload }: { groupId: string; invites: Invite[]; reload: () => void }) {
  const { sending, error, run } = useAction();
  const create = (submit: FormEvent<HTMLFormElement>) => {
    submit.preventDefault();
    const days = Number(new FormData(submit.currentTarget).get("days")) as (typeof INVITE_DAYS)[number];
    void run(() => createInvite(groupId, { days }), reload);
  };
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-xl font-bold">招待リンク</h2>
      <p className="text-sm">
        リンクを知っている人は、期限まで誰でも参加して、全員のリストを見られます。参加してほしい人にだけ送ってください。
      </p>
      {invites.length > 0 && (
        <ul aria-label="使える招待リンク" className="flex flex-col gap-3">
          {invites.map((invite) => (
            <li key={invite.id}>
              <InviteCard
                invite={invite}
                disabled={sending}
                revoke={() => void run(() => deleteInvite(groupId, invite.id), reload)}
              />
            </li>
          ))}
        </ul>
      )}
      <form method="post" onSubmit={create} className="flex flex-col gap-3">
        <SelectField label="期限" name="days" defaultValue={7}>
          {INVITE_DAYS.map((days) => (
            <NativeSelectOption key={days} value={days}>
              {days}日間
            </NativeSelectOption>
          ))}
        </SelectField>
        <SubmitButton disabled={sending || invites.length >= INVITES_MAX}>招待リンクを作る</SubmitButton>
      </form>
      <FieldError>{error}</FieldError>
    </section>
  );
}

const formatExpiry = (date: string) =>
  new Date(date).toLocaleString("ja-JP", { month: "numeric", day: "numeric", hour: "numeric", minute: "2-digit" });

function InviteCard({ invite, disabled, revoke }: { invite: Invite; disabled: boolean; revoke: () => void }) {
  const [copied, setCopied] = useState("");
  // 読み込みのあとにだけ描くので、location を使える。
  const url = inviteUrl(location.origin, invite.token);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied("コピーしました");
    } catch {
      setCopied("コピーできませんでした。上のリンクを長押しして、コピーしてください");
    }
  };
  return (
    <Card className="gap-2 px-4">
      <p>{formatExpiry(invite.expiresAt)} まで</p>
      <Input readOnly aria-label="招待リンク" value={url} onFocus={(focus) => focus.target.select()} />
      <Button variant="outline" onClick={copy}>
        リンクをコピー
      </Button>
      <p role="status" className="text-sm empty:hidden">
        {copied}
      </p>
      <DeleteButton
        title="この招待リンクを取り消しますか?"
        description="このリンクからは参加できなくなります。もう参加した人は、そのまま残ります。"
        action="取り消す"
        disabled={disabled}
        onDelete={revoke}
      >
        取り消す
      </DeleteButton>
    </Card>
  );
}
