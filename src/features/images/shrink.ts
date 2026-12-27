import { IMAGE_EDGE_MAX, type ImageKind } from "@/server/image-rules";

/**
 * 送る前に、保存する大きさまで縮める。会場の弱い電波でも写真を送れて、端末の容量も使いすぎない。
 * 原寸で残すお品書きと、この端末で読めない画像はそのまま返す(形式はサーバが確かめる)。
 */
export async function shrinkImage(file: Blob, kind: ImageKind): Promise<Blob> {
  const edge = IMAGE_EDGE_MAX[kind];
  if (edge === null) return file;
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, edge / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d");
    if (!context) return file;
    // JPEG は透明にできないので、透けている所が黒くならないようにする。
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    return await new Promise<Blob>((resolve) =>
      canvas.toBlob((blob) => resolve(blob ?? file), "image/jpeg", 0.88),
    );
  } catch {
    return file;
  }
}
