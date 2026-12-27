"use client";

import { useRouter } from "next/navigation";
import { type ReactNode, useEffect } from "react";
import { checkSession } from "./check-session";
import { saveCurrentUser, useCurrentUser } from "./current-user";

/**
 * ログインしている人にだけ中身を出す。していなければログイン画面へ移す。
 * 端末の記録で先に画面を出し、裏でサーバに確かめるので、電波が悪くても待たせない。
 */
export function RequireLogin({ children }: { children: ReactNode }) {
  const router = useRouter();
  const user = useCurrentUser();
  const userId = user?.id;

  useEffect(() => {
    if (user === null) router.replace("/login");
  }, [user, router]);

  // 期限切れや、パスワードの変更によるログアウトに気づくため、アプリが表に出るたびに確かめる。
  useEffect(() => {
    if (!userId) return;
    let stopped = false;
    const check = async () => {
      if (document.visibilityState !== "visible") return;
      const result = await checkSession();
      if (!stopped && result !== "unknown") saveCurrentUser(result);
    };
    check();
    document.addEventListener("visibilitychange", check);
    return () => {
      stopped = true;
      document.removeEventListener("visibilitychange", check);
    };
  }, [userId]);

  if (user === null) return null;
  // まだ分からない間は隠しておく。描画はするので、Next.js が画面の切り替えの速さを検証できる。
  return (
    <div hidden={!user} className="flex flex-1 flex-col">
      {children}
    </div>
  );
}
