"use client";

import { type ReactNode, useEffect, useState } from "react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";

/** 削除のボタン。押すと確認を出し、そこで選んだときだけ onDelete を呼ぶ。 */
export function DeleteButton({
  title,
  description,
  disabled,
  onDelete,
  action = "削除する",
  children,
}: {
  title: string;
  description: string;
  disabled: boolean;
  onDelete: () => void;
  /** 確認で押すボタンの文。 */
  action?: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  // 画面を離れても状態は残るので、「戻る」で離れたときに確認を閉じておく。
  useEffect(() => () => setOpen(false), []);

  return (
    <AlertDialog open={open} onOpenChange={setOpen}>
      <AlertDialogTrigger disabled={disabled} render={<Button variant="destructive" />}>
        {children}
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle className="min-w-0 break-words">{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>やめる</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            onClick={() => {
              setOpen(false);
              onDelete();
            }}
          >
            {action}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
