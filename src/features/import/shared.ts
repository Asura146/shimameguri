import { findPostUrl } from "@/lib/parser/post-url";

// Android の共有で受け取ったもの。Service Worker が端末に置き、取り込みの画面が読む。
// サーバへは、画面で「読み取る」や「登録する」を押すまで送らない。

/** 共有を受け取る URL と、受け取ったあとに開く画面。 */
export const SHARE_PATH = "/share";
export const SHARED_PAGE = "/import";

const CACHE = "shared-post";
const POST_KEY = "/shared/post";
const imageKey = (index: number) => `/shared/images/${index}`;
/** 取り込まずに忘れていたものを、後の取り込みに混ぜない。 */
const KEEP = 24 * 60 * 60 * 1000;

type SharedPost = { url: string; text: string };
export type Shared = SharedPost & { images: File[] };

/** X の共有は、URL を text に入れて渡すことが多い。URL と本文に分ける。 */
export function splitShared(parts: { title: string; text: string; url: string }): SharedPost {
  const found = findPostUrl(parts.url) ?? findPostUrl(parts.text);
  const text = found ? parts.text.replace(found.raw, "").trim() : parts.text.trim();
  // 題名は「Xのポスト」のような決まり文句のことがあるので、ほかに何も無いときだけ使う。
  return { url: found?.url ?? "", text: text || (found ? "" : parts.title.trim()) };
}

/** 前に受け取ったものは残さず、最後の共有だけを持つ。 */
export async function saveShared(form: FormData, now = Date.now()) {
  const part = (name: string) => {
    const value = form.get(name);
    return typeof value === "string" ? value : "";
  };
  const images = form.getAll("images").filter((value): value is File => value instanceof File && value.size > 0);
  await caches.delete(CACHE);
  const cache = await caches.open(CACHE);
  for (const [index, image] of images.entries()) {
    await cache.put(imageKey(index), new Response(image, { headers: { "Content-Type": image.type } }));
  }
  // これがあれば全部そろっていると分かるよう、最後に置く。
  const post = splitShared({ title: part("title"), text: part("text"), url: part("url") });
  await cache.put(POST_KEY, Response.json({ ...post, count: images.length, savedAt: now }));
}

/** 受け取ったものを読む。無ければ null。 */
export async function readShared(now = Date.now()): Promise<Shared | null> {
  // https でない開発用の URL などには、caches が無い。
  if (!("caches" in globalThis) || !(await caches.has(CACHE))) return null;
  const cache = await caches.open(CACHE);
  const saved = await cache.match(POST_KEY);
  if (!saved) return null;
  const { url, text, count, savedAt } = (await saved.json()) as SharedPost & { count: number; savedAt: number };
  if (now - savedAt > KEEP) {
    await clearShared();
    return null;
  }
  const images: File[] = [];
  for (let index = 0; index < count; index++) {
    const blob = await (await cache.match(imageKey(index)))?.blob();
    if (blob) images.push(new File([blob], `shared-${index}`, { type: blob.type }));
  }
  return url || text || images.length > 0 ? { url, text, images } : null;
}

export async function clearShared() {
  if ("caches" in globalThis) await caches.delete(CACHE);
}
