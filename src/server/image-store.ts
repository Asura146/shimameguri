import { randomUUID } from "node:crypto";
import { copyFile, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { and, eq, isNotNull, notInArray } from "drizzle-orm";
import sharp from "sharp";
import type { Database } from "./db";
import { circles, images, items, mapPages, menuImages, purchases } from "./db/schema";
import {
  IMAGE_EDGE_MAX,
  IMAGE_PIXELS_MAX,
  IMAGE_SIZES,
  type ImageKind,
  type ImageSize,
  type ImageType,
  THUMB_EDGE,
} from "./image-rules";

/** width と height は full の大きさ。 */
export type StoredImage = { type: ImageType; width: number; height: number } & Record<ImageSize, Buffer>;

/** イベントごとにフォルダを分ける。ID は必ず UUID だと確かめてから渡す。 */
const eventDir = (dir: string, eventId: string) => path.join(/* turbopackIgnore: true */ dir, eventId);
const filePath = (dir: string, eventId: string, imageId: string, size: ImageSize) =>
  path.join(eventDir(dir, eventId), `${imageId}.${size}`);

/**
 * 送られたファイルを、保存する形に作り直す。画像として読めなければ null。
 * 作り直すと、撮影位置などの EXIF と、画像の後ろに付いた余分なデータが残らない。向きは先に画像へ反映する。
 */
export async function convertImage(input: Buffer, kind: ImageKind): Promise<StoredImage | null> {
  try {
    const source = sharp(input, { limitInputPixels: IMAGE_PIXELS_MAX, failOn: "error" });
    const { format } = await source.metadata();
    const image = source.autoOrient();
    const edge = IMAGE_EDGE_MAX[kind];
    if (edge) image.resize({ width: edge, height: edge, fit: "inside", withoutEnlargement: true });
    let type: ImageType;
    if (format === "jpeg") {
      type = "image/jpeg";
      image.jpeg({ quality: 92, chromaSubsampling: "4:4:4" });
    } else if (format === "png") {
      type = "image/png";
      image.png();
    } else if (format === "webp") {
      type = "image/webp";
      image.webp({ quality: 92 });
    } else return null;
    const { data: full, info } = await image.toBuffer({ resolveWithObject: true });
    const thumb = await sharp(full, { limitInputPixels: IMAGE_PIXELS_MAX })
      .resize({ width: THUMB_EDGE, height: THUMB_EDGE, fit: "inside", withoutEnlargement: true })
      .webp({ quality: 78 })
      .toBuffer();
    return { type, width: info.width, height: info.height, full, thumb };
  } catch {
    return null;
  }
}

/** 書きかけのファイルを配信しないよう、別の名前で書いてから置き換える。 */
export async function writeImage(dir: string, eventId: string, imageId: string, image: StoredImage) {
  await mkdir(eventDir(dir, eventId), { recursive: true });
  for (const size of IMAGE_SIZES) {
    const target = filePath(dir, eventId, imageId, size);
    const part = `${target}.${randomUUID()}.part`;
    try {
      await writeFile(part, image[size]);
      await rename(part, target);
    } catch (error) {
      await rm(part, { force: true });
      throw error;
    }
  }
}

type Stored = { eventId: string; imageId: string };

/** 保存済みの画像を、別のイベントの画像として写す。元のファイルが無ければ false。 */
export async function copyImage(dir: string, from: Stored, to: Stored) {
  await mkdir(eventDir(dir, to.eventId), { recursive: true });
  try {
    for (const size of IMAGE_SIZES) {
      await copyFile(filePath(dir, from.eventId, from.imageId, size), filePath(dir, to.eventId, to.imageId, size));
    }
    return true;
  } catch (error) {
    await removeImage(dir, to.eventId, to.imageId);
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw error;
  }
}

/** ファイルが無ければ null。 */
export async function readImage(dir: string, eventId: string, imageId: string, size: ImageSize) {
  try {
    return await readFile(filePath(dir, eventId, imageId, size));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

/** DB からは消えているので、ファイルを消せなくても画面からは見えない。操作は失敗にせず、記録だけ残す。 */
const removeQuietly = (target: string) =>
  rm(target, { recursive: true, force: true }).catch((error) => console.error("画像のファイルを消せない", error));

export async function removeImage(dir: string, eventId: string, imageId: string) {
  for (const size of IMAGE_SIZES) await removeQuietly(filePath(dir, eventId, imageId, size));
}

export async function removeEventImages(dir: string | undefined, eventId: string) {
  if (dir) await removeQuietly(eventDir(dir, eventId));
}

/**
 * どこからも使われなくなった画像を消す。
 * 画像の登録と、使う側への紐づけは1つのトランザクションで行うので、登録の途中のものは消えない。
 */
export async function sweepImages(db: Database, dir: string | undefined, eventId: string) {
  const unused = await db
    .delete(images)
    .where(
      and(
        eq(images.eventId, eventId),
        notInArray(images.id, db.select({ id: menuImages.imageId }).from(menuImages)),
        notInArray(images.id, db.select({ id: mapPages.imageId }).from(mapPages)),
        // not in は、相手に null が1つでもあると何にも当てはまらなくなるので、必ず除く。
        ...[circles.iconImageId, items.imageId, purchases.imageId].map((column) =>
          notInArray(images.id, db.select({ id: column }).from(column.table).where(isNotNull(column))),
        ),
      ),
    )
    .returning({ id: images.id });
  if (dir) for (const { id } of unused) await removeImage(dir, eventId, id);
}
