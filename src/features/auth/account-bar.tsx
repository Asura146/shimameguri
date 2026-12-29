"use client";

import Link from "next/link";
import { useState } from "react";
import { Button, buttonVariants } from "@/components/ui/button";
import { FieldError } from "@/components/ui/field";
import { countWaiting } from "@/features/offline/records";
import { forgetUser } from "@/features/offline/saved-events";
import { syncRecords } from "@/features/offline/sync";
import { authClient } from "./client";
import { saveCurrentUser, useCurrentUser } from "./current-user";

/** イベント一覧の上に出す、ログインしている人の名前と、通知の設定、ログアウト。 */
export function AccountBar() {
  const user = useCurrentUser();
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);

  const logout = async () => {
    setError("");
    setSending(true);
    // 端末の記録はログアウトで消すので、先に同期する。
    await syncRecords();
    const waiting = user ? await countWaiting(user.id) : 0;
    if (waiting > 0) {
      setSending(false);
      setError(`同期していない記録が${waiting}件あります。電波のあるところで試してください`);
      return;
    }
    const result = await authClient.signOut().catch(() => null);
    setSending(false);
    // サーバ側のログインが残ったまま、ログアウトしたように見せない。
    if (result?.data) {
      if (user) await forgetUser(user.id).catch(() => {});
      saveCurrentUser(null);
    } else setError("ログアウトできませんでした。電波のあるところで試してください");
  };

  return (
    <header className="mx-auto w-full max-w-md px-6 pt-3">
      <div className="flex items-center justify-between gap-4">
        <span className="truncate">{user?.name}</span>
        <div className="flex shrink-0 gap-4">
          <Link href="/notifications" className={buttonVariants({ variant: "link", size: "inline" })}>
            通知
          </Link>
          <Button variant="link" size="inline" onClick={logout} disabled={sending}>
            ログアウト
          </Button>
        </div>
      </div>
      <FieldError>{error}</FieldError>
    </header>
  );
}
