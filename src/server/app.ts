import { Hono } from "hono";
import { createMiddleware } from "hono/factory";
import { type Auth, getAuth, type UserEnv } from "./auth";
import { type Database, getDb } from "./db";
import { errandRoutes } from "./errands";
import { eventRoutes, eventTemplateRoutes } from "./events";
import { groupRoutes, inviteRoutes } from "./groups";
import { fetchPost } from "./oembed";
import { settlementRoutes } from "./settlements";

export function createApp(
  auth: () => Auth,
  db: () => Database,
  /** 画像の保存先。決めていなければ、画像だけが使えない。 */
  imageDir: () => string | undefined = () => process.env.IMAGE_STORAGE_DIR || undefined,
  /** X からポストを読む。テストで差し替える。 */
  readPost: typeof fetchPost = fetchPost,
) {
  const requireUser = createMiddleware<UserEnv>(async (c, next) => {
    const session = await auth().api.getSession({ headers: c.req.raw.headers });
    if (!session) return c.json({ error: "ログインしてください" }, 401);
    c.set("user", session.user);
    await next();
  });

  return (
    new Hono<UserEnv>()
      .basePath("/api")
      // 途中のキャッシュに残って、ほかの人に見えたり古い内容が返ったりしないようにする。
      .use(async (c, next) => {
        await next();
        c.header("Cache-Control", "private, no-store");
      })
      .get("/health", (c) =>
        // コミット番号は本番用イメージを作るときに埋め込む。手元では無いので null になる。
        c.json({ status: "ok", commit: process.env.COMMIT_SHA || null }),
      )
      .on(["GET", "POST"], "/auth/*", (c) => auth().handler(c.req.raw))
      // ここから下は、ログインしていないと使えない。新しい API は必ずこの下に足す。
      .use(requireUser)
      .get("/me", (c) => {
        const { id, name, email } = c.get("user");
        return c.json({ id, name, email });
      })
      .route("/event-templates", eventTemplateRoutes(db))
      .route("/groups", groupRoutes(db))
      .route("/invites", inviteRoutes(db))
      .route("/errands", errandRoutes(db))
      .route("/settlements", settlementRoutes(db))
      .route("/events", eventRoutes(db, imageDir, readPost))
  );
}

export const app = createApp(getAuth, getDb);
export type AppType = typeof app;
