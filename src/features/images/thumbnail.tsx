"use client";

import { type ReactNode, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogTitle, DialogTrigger, FullScreenDialogContent } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { EventImage } from "./event-image";

/** 小さい画像。押すと画面いっぱいに開く。 */
export function Thumbnail({
  eventId,
  imageId,
  alt,
  className,
  actions,
}: {
  eventId: string;
  imageId: string;
  alt: string;
  className?: string;
  /** 開いた画面の下に置くボタン。 */
  actions?: ReactNode;
}) {
  return (
    <ZoomDialog
      alt={alt}
      small={<EventImage eventId={eventId} imageId={imageId} size="thumb" alt="" className={cn("size-16 rounded-lg", className)} />}
      large={(size) => <EventImage eventId={eventId} imageId={imageId} size="full" alt={alt} className={size} />}
      actions={actions}
    />
  );
}

/** 押すと画面いっぱいに開く画像の枠。まだ送っていない画像にも使う。 */
export function ZoomDialog({
  alt,
  small,
  large,
  actions,
}: {
  alt: string;
  small: ReactNode;
  /** 開いたときの画像。渡された大きさで出す。 */
  large: (className: string) => ReactNode;
  actions?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [zoomed, setZoomed] = useState(false);
  // 画面を離れても状態は残るので、「戻る」で離れたときに閉じておく。
  useEffect(() => () => setOpen(false), []);

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        setZoomed(false);
      }}
    >
      <DialogTrigger
        aria-label={`${alt}を拡大`}
        className="shrink-0 rounded-lg outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        {small}
      </DialogTrigger>
      <FullScreenDialogContent>
        <div className="flex items-center justify-between gap-4 px-4">
          <DialogTitle className="min-w-0 truncate">{alt}</DialogTitle>
          <div className="flex shrink-0 gap-4">
            <Button variant="link" size="inline" onClick={() => setZoomed(!zoomed)}>
              {zoomed ? "全体を表示" : "拡大"}
            </Button>
            <DialogClose render={<Button variant="link" size="inline" />}>閉じる</DialogClose>
          </div>
        </div>
        {/* 拡大すると幅が画面の2.5倍になり、指でずらして読める。 */}
        <div className="flex min-h-0 flex-1 overflow-auto">
          {large(cn("m-auto object-contain", zoomed ? "h-auto w-[250%] max-w-none" : "size-full"))}
        </div>
        {actions && <div className="flex flex-col gap-2 p-4">{actions}</div>}
      </FullScreenDialogContent>
    </Dialog>
  );
}
