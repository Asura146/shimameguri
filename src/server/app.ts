import { Hono } from "hono";

export const app = new Hono().basePath("/api").get("/health", (c) => {
  // 途中のキャッシュが古い版の番号を返さないようにする。
  c.header("Cache-Control", "no-store");
  // コミット番号は本番用イメージを作るときに埋め込む。手元では無いので null になる。
  return c.json({ status: "ok", commit: process.env.COMMIT_SHA || null });
});
export type AppType = typeof app;
