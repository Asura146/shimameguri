import * as z from "zod";
import { findPostUrl } from "@/lib/parser/post-url";
import type { ImportedPost } from "./import-rules";

/** 画面が応答を待つ時間(15秒)より短くする。 */
const TIMEOUT = 8000;

const answer = z.object({ author_name: z.string(), author_url: z.string(), html: z.string() });

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", mdash: "—", hellip: "…" };

/** 「&amp;lt;」を「<」まで戻しすぎないよう、1回で置き換える。 */
const decode = (text: string) =>
  text.replace(/&(?:#x([0-9a-f]{1,6})|#(\d{1,7})|([a-z]+));/gi, (whole, hex?: string, decimal?: string, name?: string) => {
    if (name) return ENTITIES[name.toLowerCase()] ?? whole;
    const code = hex ? parseInt(hex, 16) : Number(decimal);
    return code <= 0x10ffff ? String.fromCodePoint(code) : whole;
  });

/** 埋め込み用の HTML から、本文だけを文字で取り出す。 */
export function readEmbed(html: string): Pick<ImportedPost, "text" | "truncated"> {
  const body = /<p\b[^>]*>([\s\S]*?)<\/p>/i.exec(html)?.[1] ?? "";
  const text = decode(body.replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]*>/g, "")).trim();
  // 途中までのときは、「…」のあとに続きや画像へのリンクが付く。
  const end = text.replace(/(?:\s*(?:https?:\/\/t\.co\/\w+|pic\.(?:twitter|x)\.com\/\w+))+$/i, "");
  return { text, truncated: /(?:…|\.\.\.)$/.test(end) };
}

/**
 * X の埋め込み用 API(oEmbed)でポストを読む。認証は要らず、画像は取れない。
 * missing は、消されたか公開されていないこと。failed は、X につながらないか応答の形が変わったこと。
 * url は parsePostUrl でそろえたものだけを渡す。
 */
export async function fetchPost(url: string, request: typeof fetch = fetch): Promise<ImportedPost | "missing" | "failed"> {
  try {
    const query = new URLSearchParams({ url, omit_script: "1", dnt: "true", lang: "ja" });
    const res = await request(`https://publish.x.com/oembed?${query}`, { signal: AbortSignal.timeout(TIMEOUT) });
    if ([401, 403, 404].includes(res.status)) return "missing";
    if (!res.ok) return "failed";
    const { author_name, author_url, html } = answer.parse(await res.json());
    const handle = /\.com\/(\w{1,15})\/?$/.exec(author_url)?.[1] ?? findPostUrl(url)?.handle ?? "";
    return { ...readEmbed(html), authorName: author_name, xHandle: handle };
  } catch {
    return "failed";
  }
}
