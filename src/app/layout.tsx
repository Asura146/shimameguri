import type { Metadata, Viewport } from "next";
import { ServiceWorker } from "@/components/service-worker";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "しまめぐり", template: "%s | しまめぐり" },
  description: "同人誌即売会の買い物とお使いを管理するアプリ",
  appleWebApp: { capable: true, title: "しまめぐり", statusBarStyle: "default" },
  // 金額やスペース番号が、電話番号のリンクに変わらないようにする。
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#0a0a0a" },
  ],
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="ja" className="h-full antialiased">
      <body className="flex min-h-full flex-col pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]">
        {children}
        <ServiceWorker />
      </body>
    </html>
  );
}
