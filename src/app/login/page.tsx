import type { Metadata } from "next";
import Link from "next/link";
import { LoginForm } from "@/features/auth/login-form";

export const metadata: Metadata = { title: "ログイン" };

export default function Login() {
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-6 p-6">
      <h1 className="text-3xl font-bold">しまめぐり</h1>
      <LoginForm />
      <Link href="/signup" className="flex min-h-11 items-center justify-center font-bold underline">
        はじめての方は新規登録
      </Link>
    </main>
  );
}
