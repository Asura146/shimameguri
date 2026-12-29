"use client";

import { useState } from "react";
import { DeleteButton } from "@/components/delete-button";
import { FieldError } from "@/components/ui/field";
import { deleteImage, uploadImage } from "./api";
import { PickButton } from "./pick-button";
import { Thumbnail } from "./thumbnail";

/** 配置のお品書き。選ぶとすぐに送る。 */
export function MenuImages({
  eventId,
  exhibitId,
  imageIds,
  circleName,
  editable,
  reload,
}: {
  eventId: string;
  exhibitId: string;
  imageIds: string[];
  circleName: string;
  /** 追加と削除ができるか。 */
  editable: boolean;
  /** 送ったあとに、サークルを読み直す。 */
  reload: () => void;
}) {
  const [progress, setProgress] = useState("");
  const [error, setError] = useState("");
  const busy = progress !== "";

  const add = async (files: File[]) => {
    setError("");
    const failed: string[] = [];
    // 選んだ順に並ぶよう、1枚ずつ送る。
    for (const [index, file] of files.entries()) {
      setProgress(`送っています…(${index + 1}/${files.length})`);
      const sent = await uploadImage(eventId, { id: crypto.randomUUID(), kind: "menu", targetId: exhibitId }, file);
      if (sent.result !== "saved") failed.push(sent.error);
    }
    setProgress("");
    if (failed.length > 0) {
      setError(`${files.length > 1 ? `${files.length}枚のうち${failed.length}枚を保存できませんでした。` : ""}${failed[0]}`);
    }
    if (failed.length < files.length) reload();
  };

  const remove = async (imageId: string) => {
    setError("");
    setProgress("削除しています…");
    const failure = await deleteImage(eventId, imageId);
    setProgress("");
    if (failure) setError(failure);
    else reload();
  };

  if (!editable && imageIds.length === 0) return null;
  return (
    <div className="mt-2 flex flex-col gap-2">
      {imageIds.length > 0 && (
        <ul aria-label="お品書き" className="flex flex-wrap gap-2">
          {imageIds.map((imageId, index) => {
            const alt = `${circleName}のお品書き${imageIds.length > 1 ? ` ${index + 1}` : ""}`;
            return (
              <li key={imageId}>
                <Thumbnail
                  eventId={eventId}
                  imageId={imageId}
                  alt={alt}
                  className="size-24"
                  actions={
                    editable && (
                      <>
                        {/* 開いた画面の後ろに隠れるので、ここにも出す。 */}
                        <FieldError>{error}</FieldError>
                        <DeleteButton
                          title="このお品書きを削除しますか?"
                          description="元に戻せません。"
                          disabled={busy}
                          onDelete={() => remove(imageId)}
                        >
                          このお品書きを削除
                        </DeleteButton>
                      </>
                    )
                  }
                />
              </li>
            );
          })}
        </ul>
      )}
      {editable && (
        <PickButton multiple disabled={busy} onPick={add}>
          {progress || "お品書きを追加"}
        </PickButton>
      )}
      <FieldError>{error}</FieldError>
    </div>
  );
}
