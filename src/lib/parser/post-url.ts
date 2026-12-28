/** ポストの URL。handle は、URL から分からなければ ""。 */
export type PostUrl = { url: string; handle: string };

const PATTERN =
  /(?:https?:\/\/)?(?:(?:www|mobile)\.)?(?:x|twitter)\.com\/(?:i\/(?:web\/)?|([A-Za-z0-9_]{1,15})\/)status(?:es)?\/(\d{1,20})(?!\d)[^\s]*/i;

/** 文の中から、最初のポストの URL を探す。共有で付く「?s=20」などは落とし、決まった形にそろえる。 */
export function findPostUrl(text: string): (PostUrl & { raw: string }) | null {
  const match = PATTERN.exec(text);
  if (!match) return null;
  const [raw, handle = "", id] = match;
  return { raw, handle, url: `https://x.com/${handle || "i"}/status/${id}` };
}

/** URL の欄に入れたものを読む。ポストの URL だけでなければ null。 */
export function parsePostUrl(text: string): PostUrl | null {
  const found = findPostUrl(text.trim());
  return found && found.raw === text.trim() ? { url: found.url, handle: found.handle } : null;
}
