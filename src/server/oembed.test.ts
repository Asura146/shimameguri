import { expect, test, vi } from "vitest";
import { fetchPost, readEmbed } from "./oembed";

const embed = (body: string) =>
  `<blockquote class="twitter-tweet"><p lang="ja" dir="ltr">${body}</p>&mdash; しま子 (@shima_ko) <a href="https://x.com/shima_ko/status/1">2026年12月24日</a></blockquote>\n\n`;
const URL_1 = "https://x.com/shima_ko/status/1";

test("本文だけを、改行と記号を戻して取り出す", () => {
  const html = embed('新刊 &amp; 既刊<br>2日目 東ア-01a<br><br>&lt;500円&gt; &amp;lt; &#39;本&#x27; <a href="https://t.co/x">#C109</a>');
  expect(readEmbed(html)).toEqual({ text: "新刊 & 既刊\n2日目 東ア-01a\n\n<500円> &lt; '本' #C109", truncated: false });
});

test.each([
  ["続きは…", true],
  ['お品書き… <a href="https://t.co/abc">https://t.co/abc</a>', true],
  ['お品書き… <a href="https://t.co/abc">https://t.co/abc</a> <a href="https://t.co/d">pic.twitter.com/d</a>', true],
  ['お楽しみに…!2日目 東ア-01a <a href="https://t.co/d">pic.twitter.com/d</a>', false],
])("途中切れに気づく: %s", (body, truncated) => {
  expect(readEmbed(embed(body)).truncated).toBe(truncated);
});

test("投稿者と本文を返し、決まった宛先にだけ聞く", async () => {
  const request = vi.fn<typeof fetch>(async () =>
    Response.json({ author_name: "しま子@C109 2日目東ア01a", author_url: "https://x.com/shima_ko", html: embed("C109の新刊です") }),
  );
  expect(await fetchPost(URL_1, request)).toEqual({
    text: "C109の新刊です",
    authorName: "しま子@C109 2日目東ア01a",
    xHandle: "shima_ko",
    truncated: false,
  });
  const asked = new URL(String(request.mock.calls[0][0]));
  expect([asked.origin, asked.pathname, asked.searchParams.get("url")]).toEqual(["https://publish.x.com", "/oembed", URL_1]);
});

test.each([
  ["消されている", async () => new Response("", { status: 404 }), "missing"],
  ["非公開", async () => new Response("", { status: 403 }), "missing"],
  ["X の不調", async () => new Response("", { status: 500 }), "failed"],
  ["形が変わった", async () => Response.json({ hello: 1 }), "failed"],
  ["つながらない", async () => Promise.reject(new TypeError()), "failed"],
])("読めないとき: %s", async (_, request, want) => {
  expect(await fetchPost(URL_1, request as typeof fetch)).toBe(want);
});
