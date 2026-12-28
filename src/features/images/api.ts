import { isRefused, remove } from "@/lib/api-client";
import type { ImageKind, ImageSize } from "@/server/image-rules";

/** お品書きは大きいので、ほかの API より長く待つ。 */
const TIMEOUT = 120_000;

const imagePath = (eventId: string, imageId: string) => `/api/events/${eventId}/images/${imageId}`;

export const imageUrl = (eventId: string, imageId: string, size: ImageSize) => `${imagePath(eventId, imageId)}/${size}`;

/** 結果の意味は recordPurchase と同じ。error は、画面に出す文。 */
type Sent = { result: "saved" } | { result: "rejected" | "failed"; error: string };

/** 画像を保存して、サークルや頒布物に付ける。同じ id で送り直しても、1枚しかできない。 */
export async function uploadImage(
  eventId: string,
  // pageNo は、会場マップのページだけで使う。
  { id, kind, targetId, pageNo }: { id: string; kind: ImageKind; targetId: string; pageNo?: number },
  body: Blob,
): Promise<Sent> {
  try {
    const res = await fetch(`${imagePath(eventId, id)}?${new URLSearchParams({ kind, targetId, ...(pageNo && { pageNo: String(pageNo) }) })}`, {
      method: "PUT",
      body,
      signal: AbortSignal.timeout(TIMEOUT),
    });
    if (res.ok) return { result: "saved" };
    if (isRefused(res)) {
      // 枚数や大きさの上限など、直し方が分かる文をサーバが返す。
      const { error } = (await res.json()) as { error: string };
      return { result: "rejected", error };
    }
    const errors: Record<number, string> = {
      401: "ログインが切れています。ログインし直してください",
      413: "画像が大きすぎて、サーバが受け取れませんでした",
      503: "サーバで、画像の保存先がまだ用意されていません",
    };
    return { result: "failed", error: errors[res.status] ?? "画像を保存できませんでした。時間をおいて試してください" };
  } catch {
    return { result: "failed", error: "画像を送れませんでした。電波のあるところで試してください" };
  }
}

export const deleteImage = (eventId: string, imageId: string) =>
  remove("画像", () => fetch(imagePath(eventId, imageId), { method: "DELETE", signal: AbortSignal.timeout(15_000) }));

/** 端末に保存するために読む。消されていたら null。 */
export async function fetchImage(eventId: string, imageId: string, size: ImageSize): Promise<Blob | null> {
  const res = await fetch(imageUrl(eventId, imageId, size), { signal: AbortSignal.timeout(TIMEOUT) });
  if (res.status === 404 && isRefused(res)) return null;
  // 会場の Wi-Fi のログイン画面などを、画像として保存しない。
  if (!res.ok || !res.headers.get("Content-Type")?.startsWith("image/")) throw new Error("画像を読めない");
  return res.blob();
}
