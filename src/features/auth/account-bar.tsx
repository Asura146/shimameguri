"use client";

import { useState } from "react";
import { authClient } from "./client";
import { saveCurrentUser, useCurrentUser } from "./current-user";

/** イベント一覧の上に出す、ログインしている人の名前とログアウト。 */
export function AccountBar() {
  const user = useCurrentUser();
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);

  const logout = async () => {
    setError("");
    setSending(true);
    const result = await authClient.signOut().catch(() => null);
    setSending(false);
    // サーバ側のログインが残ったまま、ログアウトしたように見せない。
    if (result?.data) saveCurrentUser(null);
    else setError("ログアウトできませんでした。電波のあるところで試してください");
  };

  return (
    <header className="mx-auto w-full max-w-md px-6 pt-3">
      <div className="flex items-center justify-between gap-4">
        <span className="truncate">{user?.name}</span>
        <button type="button" onClick={logout} disabled={sending} className="min-h-11 shrink-0 font-bold text-accent disabled:opacity-60">
          ログアウト
        </button>
      </div>
      <p role="alert" className="text-red-700 empty:hidden">
        {error}
      </p>
    </header>
  );
}
