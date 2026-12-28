"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { FieldError, FieldLegend, FieldSet } from "@/components/ui/field";
import { BlobImage } from "@/features/images/event-image";
import { PickButton } from "@/features/images/pick-button";
import { ZoomDialog } from "@/features/images/thumbnail";
import { IMAGE_BYTES_MAX, IMAGE_MB_MAX, IMAGE_TYPES, MENUS_MAX } from "@/server/image-rules";

/** 選んだお品書き。確定するまでは送らず、この画面だけが持つ。 */
export type PickedImage = { id: string; file: File };

export const pickImages = (files: File[]): PickedImage[] => files.map((file) => ({ id: crypto.randomUUID(), file }));

const isImage = ({ type }: Blob) => (IMAGE_TYPES as readonly string[]).includes(type);

export function ImagePicker({
  images,
  onChange,
  disabled,
}: {
  images: PickedImage[];
  onChange: (update: (images: PickedImage[]) => PickedImage[]) => void;
  disabled?: boolean;
}) {
  const [error, setError] = useState("");

  const add = (files: File[]) => {
    const fine = files.filter((file) => isImage(file) && file.size <= IMAGE_BYTES_MAX);
    setError(fine.length < files.length ? `JPEG・PNG・WebP で、1枚${IMAGE_MB_MAX}MBまでの画像を選んでください` : "");
    if (fine.length > 0) onChange((before) => [...before, ...pickImages(fine)].slice(0, MENUS_MAX));
  };

  // 画面のどこで貼り付けても受け取る。文字の貼り付けは、入力欄に任せる。
  useEffect(() => {
    if (disabled) return;
    const paste = (event: ClipboardEvent) => {
      const files = [...(event.clipboardData?.files ?? [])].filter(isImage);
      if (files.length === 0 || event.clipboardData?.getData("text/plain")) return;
      event.preventDefault();
      onChange((before) => [...before, ...pickImages(files)].slice(0, MENUS_MAX));
    };
    document.addEventListener("paste", paste);
    return () => document.removeEventListener("paste", paste);
  }, [disabled, onChange]);

  /** スマホには貼り付けのキーが無いので、ボタンからも読む。 */
  const pasteFromClipboard = async () => {
    try {
      const files: File[] = [];
      for (const item of await navigator.clipboard.read()) {
        const type = item.types.find((candidate) => isImage(new Blob([], { type: candidate })));
        if (type) files.push(new File([await item.getType(type)], "pasted", { type }));
      }
      if (files.length > 0) add(files);
      else setError("コピーした画像がありません");
    } catch {
      setError("コピーした画像を読めませんでした。画像を保存して「画像を選ぶ」から入れてください");
    }
  };

  return (
    <FieldSet className="gap-3">
      <FieldLegend>お品書きの画像</FieldLegend>
      {images.length > 0 && (
        <ul aria-label="選んだお品書き" className="flex flex-wrap gap-3">
          {images.map(({ id, file }, index) => {
            const alt = `選んだお品書き${images.length > 1 ? ` ${index + 1}` : ""}`;
            return (
              <li key={id} className="flex flex-col items-center">
                <ZoomDialog
                  alt={alt}
                  small={<BlobImage type={file.type} data={file} alt="" className="size-24 rounded-lg" />}
                  large={(className) => <BlobImage type={file.type} data={file} alt={alt} className={className} />}
                />
                <Button
                  variant="link"
                  size="inline"
                  disabled={disabled}
                  aria-label={`${alt}を外す`}
                  onClick={() => onChange((before) => before.filter((image) => image.id !== id))}
                  className="text-destructive"
                >
                  外す
                </Button>
              </li>
            );
          })}
        </ul>
      )}
      <div className="grid grid-cols-2 gap-3">
        <PickButton multiple disabled={disabled} onPick={add}>
          画像を選ぶ
        </PickButton>
        <Button variant="outline" disabled={disabled} onClick={pasteFromClipboard}>
          画像を貼り付ける
        </Button>
      </div>
      <FieldError>{error}</FieldError>
    </FieldSet>
  );
}
