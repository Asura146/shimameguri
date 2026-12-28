"use client";

import { useLiveQuery } from "dexie-react-hooks";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { FieldError } from "@/components/ui/field";
import { useCurrentUser } from "@/features/auth/current-user";
import { db } from "./db";
import { downloadEvent } from "./download";
import { SyncStatus, useWaitingCount } from "./sync-status";

const formatTime = (time: number) =>
  new Date(time).toLocaleString("ja-JP", { month: "numeric", day: "numeric", hour: "numeric", minute: "2-digit" });

/** 当日用ダウンロード。保存したあとは、通信できるときに開くたびに新しい内容に替わる。 */
export function DownloadCard({ eventId }: { eventId: string }) {
  const userId = useCurrentUser()?.id;
  // undefined はまだ読めていないこと。null は保存していないこと。
  const savedAt = useLiveQuery(async () => {
    const saved = userId ? await db.events.get([userId, eventId]).catch(() => undefined) : undefined;
    return saved?.savedAt ?? null;
  }, [userId, eventId]);
  const waiting = useWaitingCount();
  const [saving, setSaving] = useState(false);
  const [progress, setProgress] = useState("");
  const [error, setError] = useState("");

  const download = async () => {
    setError("");
    setSaving(true);
    setError((await downloadEvent(eventId, (done, total) => setProgress(`(画像 ${done}/${total})`))) ?? "");
    setSaving(false);
    setProgress("");
  };

  return (
    <Card role="region" aria-label="当日用ダウンロード" className="gap-2 px-4">
      <p role="status" className="text-sm">
        {savedAt
          ? `圏外でも開けます(${formatTime(savedAt)} に保存)`
          : "前の日までに保存しておくと、圏外でも当日リストを開いて記録できます。会場マップと、頒布物を登録したサークルのお品書きも見られます。"}
      </p>
      <Button variant="outline" onClick={download} disabled={saving || savedAt === undefined}>
        {saving ? `保存しています…${progress}` : savedAt ? "もう一度保存する" : "当日用ダウンロード"}
      </Button>
      <FieldError>{error}</FieldError>
      {waiting > 0 && <SyncStatus />}
    </Card>
  );
}
