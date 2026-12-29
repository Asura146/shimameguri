import type { Metadata } from "next";
import { BackLink } from "@/components/back-link";
import { NotificationSettings } from "@/features/notifications/notification-settings";

export const metadata: Metadata = { title: "通知" };

export default function NotificationsPage() {
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-6 p-6 pt-2">
      <BackLink href="/">イベント一覧</BackLink>
      <h1 className="text-2xl font-bold">通知</h1>
      <div className="flex flex-col gap-2">
        <p>お使いを頼んだ相手が、次のことをしたときに知らせます。</p>
        <ul className="list-disc pl-6">
          <li>お使いを承諾・辞退した</li>
          <li>購入状況や支払額を記録した</li>
        </ul>
        <p className="text-sm">
          設定は端末ごとです。ログアウトすると、その端末には届かなくなります。サークルと頒布物の名前が、ロック画面に出ることがあります。
        </p>
      </div>
      <NotificationSettings />
    </main>
  );
}
