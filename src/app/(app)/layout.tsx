import { RequireLogin } from "@/features/auth/require-login";
import { RecordSync } from "@/features/offline/sync-status";

/**
 * ログインが要る画面。新しい画面はこのフォルダに足す。
 * 圏外でも開けるよう、画面は誰が開いても同じものにし、その人のデータは API から取る。
 */
export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    <RequireLogin>
      <RecordSync />
      {children}
    </RequireLogin>
  );
}
