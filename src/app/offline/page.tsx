import type { Metadata } from "next";

export const metadata: Metadata = { title: "通信できません" };

/** 保存していない画面を圏外で開いたときに、代わりに出す画面。 */
export default function Offline() {
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-4 p-6">
      <h1 className="text-2xl font-bold">通信できません</h1>
      <p>この画面は、電波のあるところで開いてください。</p>
      {/* 圏外では Link の画面切り替えに必要なデータを取れないので、ふつうのリンクで開き直す。 */}
      {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
      <a href="/" className="flex min-h-12 items-center justify-center rounded-xl bg-accent font-bold text-white">
        最初の画面へ
      </a>
    </main>
  );
}
