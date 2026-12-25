import { expect, test } from "vitest";
import { app } from "./app";

test("ヘルスチェックが応答する", async () => {
  const res = await app.request("/api/health");
  expect(await res.json()).toEqual({ status: "ok" });
});
