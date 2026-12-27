"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import { Field, SubmitButton } from "@/components/form-parts";
import { NAME_MAX, PASSWORD_MAX, PASSWORD_MIN } from "@/server/account-rules";
import { authClient } from "./client";
import { saveCurrentUser } from "./current-user";
import { useSkipIfLoggedIn } from "./use-skip-if-logged-in";

const messageFor = (status: number) => {
  if (status === 400) return "入力した内容を確かめてください";
  if (status === 422) return "このメールアドレスは使えません。登録済みなら、ログインしてください";
  if (status === 429) return "登録が続いたため、いまは受け付けられません。1時間ほど待ってください";
  return "登録できませんでした。時間をおいて試してください";
};

export function SignupForm() {
  const router = useRouter();
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  useSkipIfLoggedIn();

  const signUp = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const name = String(form.get("name")).trim();
    if (!name) {
      setError("名前を入力してください");
      return;
    }
    setError("");
    setSending(true);
    // 登録できると、そのままログインした状態になる。
    const result = await authClient.signUp
      .email({ name, email: String(form.get("email")).trim(), password: String(form.get("password")) })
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
    <form method="post" onSubmit={signUp} className="flex flex-col gap-5">
      <Field
        label="名前"
        hint="一緒に使う人に見えます(ニックネーム可)"
        name="name"
        autoComplete="nickname"
        maxLength={NAME_MAX}
        required
      />
      <Field label="メールアドレス" name="email" type="email" autoComplete="username" required />
      <div className="flex flex-col gap-2">
        <Field
          label="パスワード"
          hint={`${PASSWORD_MIN}文字以上`}
          name="password"
          type={showPassword ? "text" : "password"}
          autoComplete="new-password"
          minLength={PASSWORD_MIN}
          maxLength={PASSWORD_MAX}
          required
        />
        <label className="flex min-h-11 items-center gap-2">
          <input
            type="checkbox"
            checked={showPassword}
            onChange={(event) => setShowPassword(event.target.checked)}
            className="size-5 accent-accent"
          />
          パスワードを表示する
        </label>
      </div>
      <p role="alert" className="text-red-700 empty:hidden">
        {error}
      </p>
      <SubmitButton disabled={sending}>{sending ? "登録しています…" : "登録する"}</SubmitButton>
    </form>
  );
}
