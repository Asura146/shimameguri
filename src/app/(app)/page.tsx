import { OfflineStatus } from "@/components/offline-status";

export default function Home() {
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-6 p-6">
      <h1 className="text-3xl font-bold">しまめぐり</h1>
      <p>同人誌即売会の買い物とお使いを管理するアプリです。いまは準備中です。</p>
      <OfflineStatus />
    </main>
  );
}
