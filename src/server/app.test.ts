import { afterEach, expect, test, vi } from "vitest";
import { app } from "./app";

afterEach(() => {
  vi.unstubAllEnvs();
});

test("ヘルスチェックが動いている版のコミット番号を返す", async () => {
  vi.stubEnv("COMMIT_SHA", "abc1234");
  const res = await app.request("/api/health");
  expect(res.status).toBe(200);
  expect(res.headers.get("Cache-Control")).toBe("no-store");
  expect(await res.json()).toEqual({ status: "ok", commit: "abc1234" });
});

test("コミット番号が無くてもヘルスチェックが応答する", async () => {
  vi.stubEnv("COMMIT_SHA", "");
  const res = await app.request("/api/health");
  expect(await res.json()).toEqual({ status: "ok", commit: null });
});
