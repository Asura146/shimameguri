"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import { SubmitButton, TextField } from "@/components/form-parts";
import { buttonVariants } from "@/components/ui/button";
import { FieldError } from "@/components/ui/field";
import { useSending } from "@/components/use-sending";
import { loadEvents } from "@/features/events/api";
import { LoadStatus } from "@/features/events/load-status";
import { discardLoaded, useLoad } from "@/features/events/use-load";
import { GROUP_NAME_MAX } from "@/server/group-rules";
import { createGroup, loadGroups } from "./api";
import { EventSelect, type MyEvents, SharedNotice } from "./event-select";

/** 画面を離れても入力が残るので、リンクから開いたときは作り直す。 */
export function NewGroup() {
  return <Loaded key={useRouter().bfcacheId} />;
}

function Loaded() {
  const { state, retry } = useLoad(loadEvents, undefined);
  if (state.status !== "ready") return <LoadStatus status={state.status} retry={retry} />;
  if (state.data.events.length === 0) {
    return (
      <>
        <p>グループには、自分のイベントを1つ共有します。先にイベントを作ってください。</p>
        <Link href="/events/new" className={buttonVariants()}>
          イベントを作る
        </Link>
      </>
    );
  }
  return <Form mine={state.data} />;
}

function Form({ mine }: { mine: MyEvents }) {
  // やり直しても同じグループになるよう、フォームごとに1回だけ決める。
  const [id] = useState(() => crypto.randomUUID());
  const [error, setError] = useState("");
  const { sending, setSending, leave } = useSending();

  const save = async (submit: FormEvent<HTMLFormElement>) => {
    submit.preventDefault();
    const form = new FormData(submit.currentTarget);
    const name = String(form.get("name")).trim();
    if (!name) {
      setError("名前を入力してください");
      return;
    }
    setError("");
    setSending(true);
    const result = await createGroup({ id, name, eventId: String(form.get("eventId")) });
    if ("error" in result) {
      setSending(false);
      setError(result.error);
      return;
    }
    discardLoaded(loadGroups);
    // 作ったら、まず友達を招待する。
    leave(`/groups/${result.id}/settings`);
  };

  return (
    <form method="post" onSubmit={save} className="flex flex-col gap-5">
      <TextField label="グループの名前" name="name" maxLength={GROUP_NAME_MAX} placeholder="例: C109組" autoComplete="off" required />
      <EventSelect mine={mine} name="eventId" />
      <SharedNotice />
      <FieldError>{error}</FieldError>
      <SubmitButton disabled={sending}>作る</SubmitButton>
    </form>
  );
}
