"use client";

import { useLiveQuery } from "dexie-react-hooks";
import { ImageOffIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useCurrentUser } from "@/features/auth/current-user";
import { db } from "@/features/offline/db";
import { cn } from "@/lib/utils";
import type { ImageSize } from "@/server/image-rules";
import { imageUrl } from "./api";

type Props = { eventId: string; imageId: string; size: ImageSize; alt: string; className?: string };

/** イベントの画像。端末に保存してあればそれを出し、無ければサーバから読む。 */
export function EventImage(props: Props) {
  // 画像が替わったら、読めなかったことを忘れて作り直す。
  return <LoadedImage key={`${props.imageId}/${props.size}`} {...props} />;
}

/** 端末に保存してある画像。undefined はまだ読めていないこと。null は保存していないこと。 */
export function useSavedImage(imageId: string, size: ImageSize) {
  const userId = useCurrentUser()?.id;
  return useLiveQuery(async () => {
    if (!userId) return null;
    const read = (wanted: ImageSize) => db.images.get([userId, imageId, wanted]).catch(() => undefined);
    // この端末で付けたばかりの写真には、サムネイルがまだ無い。
    return (await read(size)) ?? (size === "thumb" ? await read("full") : undefined) ?? null;
  }, [userId, imageId, size]);
}

function LoadedImage({ eventId, imageId, size, alt, className }: Props) {
  const [failed, setFailed] = useState(false);
  const saved = useSavedImage(imageId, size);

  if (saved) return <BlobImage type={saved.type} data={saved.data} alt={alt} className={className} />;
  if (failed) {
    return (
      <span
        role={alt ? "img" : undefined}
        aria-label={alt ? `${alt}(読めません)` : undefined}
        className={cn("flex shrink-0 items-center justify-center bg-muted text-muted-foreground", className)}
      >
        <ImageOffIcon aria-hidden className="size-5" />
      </span>
    );
  }
  if (saved === undefined) return <span aria-hidden className={cn("block shrink-0 bg-muted", className)} />;
  return (
    // 権限を確かめて返す画像なので、next/image の変換とキャッシュは通さない。
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={imageUrl(eventId, imageId, size)}
      alt={alt}
      loading="lazy"
      onError={() => setFailed(true)}
      className={cn("shrink-0 bg-muted object-cover", className)}
    />
  );
}

/** 端末にある画像。まだ送っていない、選んだばかりのファイルにも使う。 */
export function BlobImage({ type, data, alt, className }: { type: string; data: BlobPart; alt: string; className?: string }) {
  const ref = useRef<HTMLImageElement>(null);
  useEffect(() => {
    const url = URL.createObjectURL(new Blob([data], { type }));
    if (ref.current) ref.current.src = url;
    return () => URL.revokeObjectURL(url);
  }, [data, type]);
  // eslint-disable-next-line @next/next/no-img-element
  return <img ref={ref} alt={alt} className={cn("shrink-0 bg-muted object-cover", className)} />;
}
