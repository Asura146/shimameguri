import { describe, expect, test } from "vitest";
import { splitShared } from "./shared";

describe("共有で受け取ったものを、URL と本文に分ける", () => {
  const shared = (parts: object) => splitShared({ title: "", text: "", url: "", ...parts });
  const url = "https://x.com/a/status/1";
  test.each([
    ["text に URL だけ", { text: `${url}?s=20` }, { url, text: "" }],
    ["text に本文と URL", { text: `2日目 東ア-01a ${url}?s=20`, title: "Xのポスト" }, { url, text: "2日目 東ア-01a" }],
    ["url に URL", { url, text: "2日目 東ア-01a" }, { url, text: "2日目 東ア-01a" }],
    ["本文だけ", { text: "2日目 東ア-01a" }, { url: "", text: "2日目 東ア-01a" }],
    ["画像だけ", {}, { url: "", text: "" }],
  ])("%s", (_, parts, want) => expect(shared(parts)).toEqual(want));
});
