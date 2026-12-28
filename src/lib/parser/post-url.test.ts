import { expect, test } from "vitest";
import { findPostUrl, parsePostUrl } from "./post-url";

test.each([
  ["https://x.com/shima_ko/status/123?s=20", "https://x.com/shima_ko/status/123", "shima_ko"],
  ["https://twitter.com/shima_ko/status/123/photo/1", "https://x.com/shima_ko/status/123", "shima_ko"],
  [" mobile.twitter.com/shima_ko/status/123 ", "https://x.com/shima_ko/status/123", "shima_ko"],
  ["https://x.com/i/web/status/123", "https://x.com/i/status/123", ""],
  ["https://x.com/i/status/123", "https://x.com/i/status/123", ""],
])("ポストの URL をそろえる: %s", (text, url, handle) => {
  expect(parsePostUrl(text)).toEqual({ url, handle });
});

test.each([
  "https://x.com/shima_ko",
  "https://example.com/shima_ko/status/123",
  "https://notx.com/shima_ko/status/123",
  "https://example.com/?u=x.com/shima_ko/status/123",
  "お品書き https://x.com/shima_ko/status/123",
  "",
])("ポストの URL だけでなければ読まない: %s", (text) => {
  expect(parsePostUrl(text)).toBeNull();
});

test("文の中からも探せる", () => {
  expect(findPostUrl("お品書きです https://x.com/a/status/1?s=20 よろしく")).toEqual({
    raw: "https://x.com/a/status/1?s=20",
    url: "https://x.com/a/status/1",
    handle: "a",
  });
});
