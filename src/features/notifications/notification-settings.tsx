"use client";

import { Button } from "@/components/ui/button";
import { FieldError } from "@/components/ui/field";
import { useAction } from "@/components/use-action";
import { LoadStatus, StaleNotice } from "@/features/events/load-status";
import { useLoad } from "@/features/events/use-load";
import { type DeviceState, loadDevice, turnOff, turnOn } from "./device";

/** この端末で、お使いの通知を受け取るかどうか。 */
export function NotificationSettings() {
  const { state, retry } = useLoad<undefined, DeviceState>(loadDevice, undefined);
  if (state.status !== "ready") return <LoadStatus status={state.status} retry={retry} target="通知の設定" />;
  return (
    <>
      {state.stale && <StaleNotice retry={retry} />}
      <Device device={state.data} reload={retry} />
    </>
  );
}

const GUIDES = {
  unsupported: "このブラウザでは、通知を使えません。",
  install:
    "iPhone と iPad では、ホーム画面に追加すると通知を使えます。Safari の共有ボタンから「ホーム画面に追加」を選び、追加したアイコンからこの画面を開いてください。",
  // 開発サーバでは Service Worker を登録しないので、待っても使えない(components/service-worker.tsx)。
  preparing:
    process.env.NODE_ENV === "production"
      ? "通知の準備ができていません。少し待ってから、画面を開き直してください。"
      : "開発サーバでは、通知を使えません。本番ビルド(npm run build と npm start)で試してください。",
  outdated:
    "アプリが前の版のままなので、通知が届かないことがあります。「新しい版があります」と出たら「更新」を押してください。出ないときは、アプリを閉じて開き直してください。",
  denied: "通知が拒否されています。端末かブラウザの設定で、しまめぐりの通知を許可してから、この画面を開き直してください。",
} as const;

function Device({ device, reload }: { device: DeviceState; reload: () => void }) {
  const { sending, error, run } = useAction();
  if (device.status !== "on" && device.status !== "off") return <p>{GUIDES[device.status]}</p>;
  return (
    <section className="flex flex-col gap-3">
      <p role="status">
        この端末の通知は<b>{device.status === "on" ? "オン" : "オフ"}</b>です。
      </p>
      {device.status === "on" ? (
        <Button variant="outline" disabled={sending} onClick={() => void run(turnOff, reload)}>
          通知をオフにする
        </Button>
      ) : (
        <Button disabled={sending} onClick={() => void run(() => turnOn(device.publicKey), reload)}>
          通知をオンにする
        </Button>
      )}
      <FieldError>{error}</FieldError>
    </section>
  );
}
