"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import { SubmitButton, TextField } from "@/components/form-parts";
import { FieldError } from "@/components/ui/field";
import { pageAfterLogin } from "@/features/groups/pending-invite";
import { authClient } from "./client";
import { saveCurrentUser } from "./current-user";
import { useSkipIfLoggedIn } from "./use-skip-if-logged-in";

const messageFor = (status: number) => {
  if (status === 400 || status === 401) return "メールアドレスかパスワードが違います";
  if (status === 429) return "続けて間違えたため、いまはログインできません。1分ほど待ってください";
  return "ログインできませんでした。時間をおいて試してください";
};

export function LoginForm() {
  const router = useRouter();
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
  useSkipIfLoggedIn();

  const login = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setError("");
    setSending(true);
    const result = await authClient.signIn
      .email({ email: String(form.get("email")).trim(), password: String(form.get("password")) })
      .catch(() => null);
    if (result?.data) {
      saveCurrentUser(result.data.user);
      router.replace(pageAfterLogin());
      return;
    }
    setSending(false);
    setError(result?.error?.status ? messageFor(result.error.status) : "通信できません。電波のあるところで試してください");
  };

  return (
    // 画面の準備ができる前に押されても、パスワードが URL に載らないよう POST にしておく。
    <form method="post" onSubmit={login} className="flex flex-col gap-5">
      <TextField label="メールアドレス" name="email" type="email" autoComplete="username" required />
      <TextField label="パスワード" name="password" type="password" autoComplete="current-password" required />
      <FieldError>{error}</FieldError>
      <SubmitButton disabled={sending}>{sending ? "確認しています…" : "ログイン"}</SubmitButton>
    </form>
  );
}
