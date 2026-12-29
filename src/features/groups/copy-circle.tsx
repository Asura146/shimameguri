"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { SelectField } from "@/components/form-parts";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { FieldError } from "@/components/ui/field";
import { Label } from "@/components/ui/label";
import { NativeSelectOption } from "@/components/ui/native-select";
import { loadCircle, loadCircles } from "@/features/circles/api";
import type { EventDetail } from "@/features/events/api";
import { discardLoaded } from "@/features/events/use-load";
import type { Purchase } from "@/features/purchases/api";
import { copyCircle, loadGroup } from "./api";

/** ほかの人のサークルの画面に置く、自分のイベントへの取り込み。 */
export function CopyCircle({ event, circleId, purchases }: { event: EventDetail; circleId: string; purchases: Purchase[] }) {
  const targets = [
    ...new Map((event.shared?.groups ?? []).flatMap(({ myEvent }) => (myEvent ? [[myEvent.id, myEvent] as const] : []))).values(),
  ];
  const [wanted, setTarget] = useState("");
  const target = targets.find(({ id }) => id === wanted) ?? targets[0];
  /** 外した頒布物。あとから増えたものは、選んだ状態で出す。 */
  const [excluded, setExcluded] = useState<string[]>([]);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState<{ href: string; text: string } | null>(null);
  // ここで読み直すと、いまの画面も作り直されて知らせが消えるので、画面を離れるときにする。
  const copied = useRef(false);
  useEffect(
    () => () => {
      if (copied.current) discardLoaded(loadCircles, loadCircle, loadGroup);
      copied.current = false;
    },
    [],
  );

  if (!target) return <p className="text-sm">グループに自分のイベントを共有すると、このサークルを取り込めます。</p>;
  const items = purchases.map(({ item }) => item);

  const copy = async () => {
    setError("");
    setDone(null);
    setSending(true);
    const itemIds = items.map(({ id }) => id).filter((id) => !excluded.includes(id));
    const result = await copyCircle(target.id, { fromEventId: event.id, circleId, itemIds });
    setSending(false);
    if ("error" in result) {
      setError(result.status === 404 ? "取り込めませんでした。共有が終わったか、消された可能性があります" : result.error);
      return;
    }
    copied.current = true;
    setDone({
      href: `/events/${target.id}/circles/${result.id}`,
      text: [
        `「${target.name}」に取り込みました(追加した頒布物 ${result.items}件)。`,
        result.skippedDays > 0 && "自分のイベントに無い開催日の分は、取り込んでいません。",
        result.skippedImages > 0 && `画像${result.skippedImages}枚は取り込めませんでした。`,
      ]
        .filter(Boolean)
        .join(""),
    });
  };

  return (
    <Card role="region" aria-label="自分のイベントに取り込む" className="gap-2 px-4">
      <h2 className="font-bold">自分のイベントに取り込む</h2>
      {targets.length > 1 ? (
        <SelectField label="取り込む先" value={target.id} onChange={(change) => setTarget(change.target.value)}>
          {targets.map(({ id, name }) => (
            <NativeSelectOption key={id} value={id}>
              {name}
            </NativeSelectOption>
          ))}
        </SelectField>
      ) : (
        <p className="text-sm break-words">取り込む先: {target.name}</p>
      )}
      {items.length > 0 && (
        <div role="group" aria-label="取り込む頒布物">
          {items.map(({ id, title }) => (
            <Label key={id} className="min-h-11 font-normal">
              <Checkbox
                checked={!excluded.includes(id)}
                disabled={sending}
                onCheckedChange={(checked) =>
                  setExcluded(checked ? excluded.filter((other) => other !== id) : [...excluded, id])
                }
              />
              <span className="min-w-0 break-words">{title}</span>
            </Label>
          ))}
        </div>
      )}
      <p className="text-sm">数量は1、優先度は「できれば」で入ります。すでにあるものは重複しません。</p>
      <Button variant="outline" onClick={copy} disabled={sending}>
        {sending ? "取り込んでいます…" : "取り込む"}
      </Button>
      <FieldError>{error}</FieldError>
      <div role="status" className="empty:hidden">
        {done && (
          <>
            <p className="text-sm break-words">{done.text}</p>
            <Link href={done.href} className={buttonVariants({ variant: "link", size: "inline" })}>
              自分のサークルを開く
            </Link>
          </>
        )}
      </div>
    </Card>
  );
}
