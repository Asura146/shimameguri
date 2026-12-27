import type { Metadata } from "next";
import Link from "next/link";
import { SignupForm } from "@/features/auth/signup-form";

export const metadata: Metadata = { title: "新規登録" };

export default function Signup() {
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-6 p-6">
      <h1 className="text-3xl font-bold">新規登録</h1>
      <SignupForm />
      <Link href="/login" className="flex min-h-11 items-center justify-center font-bold underline">
        登録済みの方はログイン
      </Link>
    </main>
  );
}
