"use client";

import { type ReactNode, useEffect, useState } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { useCurrentUser } from "@/features/auth/current-user";
import { formatYen } from "@/features/events/format";
import { discardRejected } from "./records";
import { syncRecords } from "./sync";
import { useImpulseEntries, usePhotoEntries, useRecords } from "./use-records";

/** 同期待ちがある間、送り直す間隔。 */
const RETRY_INTERVAL = 30_000;

export function useWaitingCount() {
  const entries = [...(useRecords() ?? []), ...(useImpulseEntries() ?? []), ...(usePhotoEntries() ?? [])];
  return entries.filter(({ state }) => state === "waiting").length;
}

/**
 * 記録を送るきっかけを受け持つ。画面には、断られた記録があるときだけ知らせを出す。
 * iPhone ではアプリが裏にある間は送れないので、表に出たときに必ず試す。
 */
export function RecordSync() {
  const userId = useCurrentUser()?.id;
  const waiting = useWaitingCount() > 0;
  const records = useRecords() ?? [];
  const impulses = useImpulseEntries() ?? [];
  const photos = usePhotoEntries() ?? [];
  const rejected = [
    // 払った記録なので、書き留められるよう金額も出す。
    ...records
      .filter(({ state }) => state === "rejected")
      .map(({ title, paidAmount, isErrand }) =>
        [isErrand && "お使い", `「${title}」`, paidAmount !== null && formatYen(paidAmount)].filter(Boolean).join(""),
      ),
    ...impulses
      .filter(({ state }) => state === "rejected")
      .map(({ place, amount }) => `突発購入「${place}」${formatYen(amount)}`),
    ...photos.filter(({ state }) => state === "rejected").map(({ place }) => `突発購入「${place}」の写真`),
  ];

  useEffect(() => {
    if (!userId) return;
    const sync = () => {
      if (document.visibilityState === "visible") void syncRecords();
    };
    sync();
    window.addEventListener("online", sync);
    document.addEventListener("visibilitychange", sync);
    // 電波が弱いだけのときは online にならないので、ときどき試す。
    const timer = waiting ? setInterval(sync, RETRY_INTERVAL) : undefined;
    return () => {
      window.removeEventListener("online", sync);
      document.removeEventListener("visibilitychange", sync);
      clearInterval(timer);
    };
  }, [userId, waiting]);

  if (!userId || rejected.length === 0) return null;
  return (
    <Alert role="alert" className="mx-auto mt-3 flex w-[calc(100%-3rem)] max-w-md items-center justify-between gap-4 border-destructive">
      <AlertDescription className="min-w-0 break-words text-foreground">
        次の記録は同期できませんでした。ほかの端末で消されたか、お使いを承諾した人がいるか、お使いが取り消された可能性があります:
        {rejected.join("、")}
      </AlertDescription>
      <Button variant="link" size="inline" onClick={() => discardRejected(userId)}>
        閉じる
      </Button>
    </Alert>
  );
}

/** 件数などの右に、同期待ちの数を出す。出ても下の行が動かないよう、高さは決めておく。 */
export function SyncStatus({ children }: { children?: ReactNode }) {
  const count = useWaitingCount();
  const [syncing, setSyncing] = useState(false);
  const sync = async () => {
    setSyncing(true);
    await syncRecords();
    setSyncing(false);
  };
  return (
    <div className="-my-2 flex min-h-11 items-center justify-between gap-4">
      <div>{children}</div>
      {count > 0 && (
        <div className="flex items-center gap-3">
          <span role="status">同期待ち {count}件</span>
          <Button variant="link" size="inline" onClick={sync} disabled={syncing}>
            {syncing ? "同期中…" : "同期する"}
          </Button>
        </div>
      )}
    </div>
  );
}
