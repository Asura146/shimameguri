import type { LoadedEvent } from "@/features/circles/api";
import { isAccepted } from "@/features/errands/in-day";
import { fetchImage } from "@/features/images/api";
import { IMAGE_SIZES, type ImageSize } from "@/server/image-rules";
import { db } from "./db";

/** from は、お使いの依頼者のイベント。自分のイベントの画像なら入れない。 */
type Wanted = { imageId: string; size: ImageSize; from?: string };

/**
 * 圏外でも見られるようにする画像。
 * お品書きの原寸は大きいので、頒布物を登録した配置の分だけにする。一覧に出すアイコンは全部入れる。
 * 承諾したお使いは、頼まれた頒布物と、その配置のお品書きを入れる。
 * 会場マップは会場で必ず使うので、容量や電波が足りないときのために最初に入れる。
 */
export function imagesToSave({
  exhibits,
  purchases,
  impulses,
  maps,
  errands,
}: Pick<LoadedEvent, "exhibits" | "purchases" | "impulses" | "maps" | "errands">): Wanted[] {
  const buying = new Set(purchases.map(({ item }) => item.exhibitId));
  const both = (imageId: string | null | undefined): Wanted[] =>
    imageId ? IMAGE_SIZES.map((size) => ({ imageId, size })) : [];
  // 同じ配置のものをいくつも頼まれていても、お品書きは1回だけ読む。
  const asked = new Map(
    errands
      .filter(isAccepted)
      .flatMap(({ eventId, menuImageIds, item }) =>
        [...menuImageIds, ...(item.imageId ? [item.imageId] : [])].map((imageId) => [imageId, eventId] as const),
      ),
  );
  const icons = new Set(exhibits.flatMap(({ circle }) => circle.iconImageId ?? []));
  return [
    ...maps.flatMap(({ pages }) => pages.map(({ imageId }) => ({ imageId, size: "full" as const }))),
    ...exhibits.filter(({ id }) => buying.has(id)).flatMap(({ menuImageIds }) => (menuImageIds ?? []).flatMap(both)),
    ...purchases.flatMap(({ item }) => both(item.imageId)),
    ...[...asked].flatMap(([imageId, from]) => both(imageId).map((image) => ({ ...image, from }))),
    ...[...icons].map((imageId) => ({ imageId, size: "thumb" as const })),
    ...impulses.flatMap(({ imageId }) => both(imageId)),
  ];
}

const keyOf = ({ imageId, size }: Wanted) => `${imageId}/${size}`;

async function save(
  userId: string,
  data: LoadedEvent,
  onImage: (done: number, total: number) => void,
  fetchOne: typeof fetchImage,
): Promise<number> {
  const eventId = data.event.id;
  const wanted = imagesToSave(data);
  const wantedKeys = new Set(wanted.map(keyOf));
  const inEvent = () => db.images.where("[userId+eventId]").equals([userId, eventId]);
  // 中身まで読むと重いので、キーだけを比べる。
  const saved = (await inEvent().primaryKeys()).map(([, imageId, size]) => ({ imageId, size }));
  // この端末で付けた写真は、読んだ一覧にまだ無いことがあるので残す。
  const photos = await db.photos.where("[userId+eventId]").equals([userId, eventId]).toArray();
  const keep = new Set(photos.map(({ imageId }) => imageId));
  await db.images.bulkDelete(
    saved
      .filter((image) => !wantedKeys.has(keyOf(image)) && !keep.has(image.imageId))
      .map(({ imageId, size }) => [userId, imageId, size]),
  );

  const savedKeys = new Set(saved.map(keyOf));
  const missing = wanted.filter((image) => !savedKeys.has(keyOf(image)));
  // 画面には枚数で伝えるので、原寸とサムネイルを1枚と数える。
  const count = (images: Wanted[]) => new Set(images.map(({ imageId }) => imageId)).size;
  const total = count(missing);
  for (const [index, { imageId, size, from }] of missing.entries()) {
    onImage(total - count(missing.slice(index)), total);
    try {
      const blob = await fetchOne(from ?? eventId, imageId, size);
      if (!blob) continue;
      const image = { userId, eventId, imageId, size, type: blob.type, data: await blob.arrayBuffer() };
      await db.transaction("rw", db.events, db.images, async () => {
        // 読んでいる間にログアウトしたか、イベントを消していたら、端末に残さない。
        if (await db.events.get([userId, eventId])) await db.images.put(image);
      });
    } catch {
      // 圏外か容量不足なので、続けても同じ。次に開いたときに、足りない分から続ける。
      return count(missing.slice(index));
    }
  }
  if (total > 0) onImage(total, total);
  return 0;
}

let last: Promise<unknown> = Promise.resolve();

/**
 * ダウンロードしたイベントの画像を、足りない分だけ端末に保存し、使わなくなったものを消す。
 * 保存できなかった枚数を返す。重ねて呼ばれたら1つずつ動かし、同じ画像を二重に読まないようにする。
 */
export function saveImages(
  userId: string,
  data: LoadedEvent,
  onImage: (done: number, total: number) => void = () => {},
  fetchOne: typeof fetchImage = fetchImage,
): Promise<number> {
  const result = last.then(() => save(userId, data, onImage, fetchOne));
  last = result.catch(() => {});
  return result;
}
