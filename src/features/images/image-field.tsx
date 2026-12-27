"use client";

import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import type { ImageKind } from "@/server/image-rules";
import { deleteImage, uploadImage } from "./api";
import { BlobImage, EventImage } from "./event-image";
import { PickButton } from "./pick-button";
import { shrinkImage } from "./shrink";

/** 選んだ画像。id は、送り直しても同じ画像になるよう、選んだときに決める。 */
type Picked = { id: string; file: File };

/** フォームの中で1枚の画像を選ぶ。選んだだけでは送らず、保存するときに apply で送る。 */
export function useImageField(eventId: string, kind: ImageKind, current: string | null) {
  // undefined は変えていないこと。null は外したこと。
  const [picked, setPicked] = useState<Picked | null | undefined>(undefined);
  return {
    current,
    picked,
    changed: picked !== undefined,
    pick: (file: File) => setPicked({ id: crypto.randomUUID(), file }),
    clear: () => setPicked(current ? null : undefined),
    reset: () => setPicked(undefined),
    /** 送る大きさに縮めた画像。選んでいなければ undefined。 */
    read: async () => (picked ? shrinkImage(picked.file, kind) : undefined),
    /** 変えていればサーバに反映する。失敗したときだけ、画面に出す文を返す。 */
    apply: async (targetId: string): Promise<string | undefined> => {
      if (picked === null) return current ? deleteImage(eventId, current) : undefined;
      if (!picked) return;
      const sent = await uploadImage(eventId, { id: picked.id, kind, targetId }, await shrinkImage(picked.file, kind));
      return sent.result === "saved" ? undefined : sent.error;
    },
  };
}

export function ImageField({
  label,
  field,
  eventId,
}: {
  label: string;
  field: ReturnType<typeof useImageField>;
  eventId: string;
}) {
  const id = useId();
  const { current, picked, pick, clear } = field;
  const shown = picked !== null && (picked || current);
  const preview = "size-20 rounded-lg";
  return (
    <div role="group" aria-labelledby={id} className="flex flex-col gap-2">
      <span id={id} className="font-bold">
        {label}
      </span>
      <div className="flex flex-wrap items-center gap-3">
        {picked ? (
          <BlobImage type={picked.file.type} data={picked.file} alt={`選んだ${label}`} className={preview} />
        ) : (
          shown && current && <EventImage eventId={eventId} imageId={current} size="thumb" alt={`今の${label}`} className={preview} />
        )}
        <PickButton onPick={([file]) => pick(file)}>{shown ? `${label}を変える` : `${label}を選ぶ`}</PickButton>
        {shown && (
          <Button variant="link" size="inline" onClick={clear} className="text-destructive">
            外す
          </Button>
        )}
      </div>
    </div>
  );
}
