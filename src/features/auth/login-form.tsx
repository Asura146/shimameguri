"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import { Field, SubmitButton } from "@/components/form-parts";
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
      router.replace("/");
      return;
    }
    setSending(false);
    setError(result?.error?.status ? messageFor(result.error.status) : "通信できません。電波のあるところで試してください");
  };

  return (
    // 画面の準備ができる前に押されても、パスワードが URL に載らないよう POST にしておく。
    <form method="post" onSubmit={login} className="flex flex-col gap-5">
      <Field label="メールアドレス" name="email" type="email" autoComplete="username" required />
      <Field label="パスワード" name="password" type="password" autoComplete="current-password" required />
      <p role="alert" className="text-red-700 empty:hidden">
        {error}
      </p>
      <SubmitButton disabled={sending}>{sending ? "確認しています…" : "ログイン"}</SubmitButton>
    </form>
  );
}
