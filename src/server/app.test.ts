import { eq } from "drizzle-orm";
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { createApp } from "./app";
import { createAuth } from "./auth";
import type { Database } from "./db";
import { sessions, users } from "./db/schema";
import { createTestDb } from "./db/test-db";
import { setUser } from "./users";

const ORIGIN = "http://localhost:3001";
const EMAIL = "owner@example.com";
const PASSWORD = "correct-horse-battery";

let db: Database;
let app: ReturnType<typeof createApp>;

beforeAll(async () => {
  db = await createTestDb();
});

beforeEach(async () => {
  vi.stubEnv("BETTER_AUTH_URL", ORIGIN);
  vi.stubEnv("BETTER_AUTH_SECRET", "test-only-3f9c1a7be2d84650b1c7e9a2d5f80364");
  await db.delete(users);
  await setUser(db, { email: EMAIL, name: "持ち主", password: PASSWORD });
  const auth = createAuth(db);
  app = createApp(() => auth, () => db);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

const post = (path: string, body: object, headers: Record<string, string> = {}) =>
  app.request(`${ORIGIN}/api${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: ORIGIN, ...headers },
    body: JSON.stringify(body),
  });

const signIn = (password = PASSWORD, email = EMAIL) => post("/auth/sign-in/email", { email, password });
const cookieOf = (res: Response) =>
  res.headers
    .getSetCookie()
    .map((cookie) => cookie.split(";")[0])
    .join("; ");
const me = (cookie = "") => app.request(`${ORIGIN}/api/me`, { headers: { Cookie: cookie } });

describe("ヘルスチェック", () => {
  test("ログインしていなくても、動いている版のコミット番号を返す", async () => {
    vi.stubEnv("COMMIT_SHA", "abc1234");
    const res = await app.request("/api/health");
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toContain("no-store");
    expect(await res.json()).toEqual({ status: "ok", commit: "abc1234" });
  });

  test("コミット番号が無くても応答する", async () => {
    vi.stubEnv("COMMIT_SHA", "");
    const res = await app.request("/api/health");
    expect(await res.json()).toEqual({ status: "ok", commit: null });
  });
});

describe("ログイン", () => {
  test.each(["/api/me", "/api/not-made-yet"])("ログインしていなければ %s を拒否する", async (path) => {
    const res = await app.request(path);
    expect(res.status).toBe(401);
    expect(res.headers.get("Cache-Control")).toContain("no-store");
  });

  test("ログインすると API を使える", async () => {
    const res = await signIn();
    expect(res.status).toBe(200);
    expect(res.headers.getSetCookie()[0]).toMatch(/HttpOnly/i);
    const body = await (await me(cookieOf(res))).json();
    expect(body).toEqual({ id: expect.any(String), name: "持ち主", email: EMAIL });
  });

  test("メールアドレスの大文字と小文字は区別しない", async () => {
    expect((await signIn(PASSWORD, "Owner@Example.com")).status).toBe(200);
  });

  test("パスワードが違うときと、アカウントが無いときを見分けられない", async () => {
    const wrong = await signIn("wrong-password-here");
    const unknown = await signIn(PASSWORD, "nobody@example.com");
    expect([wrong.status, unknown.status]).toEqual([401, 401]);
    expect(await wrong.json()).toEqual(await unknown.json());
  });

  test("ログアウトすると、同じ Cookie では使えない", async () => {
    const cookie = cookieOf(await signIn());
    expect((await post("/auth/sign-out", {}, { Cookie: cookie })).status).toBe(200);
    expect((await me(cookie)).status).toBe(401);
  });

  test("期限が切れたら使えない", async () => {
    const cookie = cookieOf(await signIn());
    await db.update(sessions).set({ expiresAt: new Date(Date.now() - 1000) });
    expect((await me(cookie)).status).toBe(401);
  });

  test("ほかのサイトからのログインは受け付けない", async () => {
    const res = await post(
      "/auth/sign-in/email",
      { email: EMAIL, password: PASSWORD },
      { Origin: "https://evil.example", Cookie: "a=b" },
    );
    expect(res.status).toBe(403);
  });

  test("本番では、続けて間違えると止める。ほかの人は巻き込まない", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const auth = createAuth(db);
    app = createApp(() => auth, () => db);
    const from = (ip: string) =>
      post("/auth/sign-in/email", { email: EMAIL, password: "wrong-password-here" }, { "CF-Connecting-IP": ip });
    const statuses = [];
    for (let i = 0; i < 6; i++) statuses.push((await from("203.0.113.1")).status);
    expect(statuses).toEqual([401, 401, 401, 401, 401, 429]);
    expect((await from("203.0.113.2")).status).toBe(401);
  });
});

describe("新規登録", () => {
  const signUp = (body: object = {}, headers = {}) =>
    post("/auth/sign-up/email", { email: "new@example.com", name: "新しい人", password: PASSWORD, ...body }, headers);

  test("登録するとそのままログインした状態になり、次からもログインできる", async () => {
    const res = await signUp({ name: " 新しい人 ", email: "New@Example.com" });
    expect(res.status).toBe(200);
    expect(await (await me(cookieOf(res))).json()).toEqual({
      id: expect.any(String),
      name: "新しい人",
      email: "new@example.com",
    });
    expect((await signIn(PASSWORD, "new@example.com")).status).toBe(200);
  });

  test("登録済みのメールアドレスでは登録できず、元のアカウントは変わらない", async () => {
    const res = await signUp({ email: "OWNER@example.com", password: "attacker-password" });
    expect(res.status).toBe(422);
    expect(res.headers.getSetCookie()).toEqual([]);
    expect((await signIn("attacker-password")).status).toBe(401);
    expect((await signIn()).status).toBe(200);
  });

  test.each([
    ["短いパスワード", { password: "a".repeat(11) }],
    ["長すぎるパスワード", { password: "a".repeat(129) }],
    ["空白だけの名前", { name: "  " }],
    ["長すぎる名前", { name: "あ".repeat(31) }],
    ["メールアドレスでない文字", { email: "new" }],
  ])("%sは受け付けない", async (_label, body) => {
    expect((await signUp(body)).status).toBe(400);
    expect(await db.$count(users)).toBe(1);
  });

  test("使っていない画像の欄は、登録でも変更でも保存しない", async () => {
    const cookie = cookieOf(await signUp({ image: "https://evil.example/a.png" }));
    const res = await post("/auth/update-user", { image: "https://evil.example/b.png" }, { Cookie: cookie });
    expect(res.status).toBe(200);
    const [user] = await db.select().from(users).where(eq(users.email, "new@example.com"));
    expect(user).toMatchObject({ name: "新しい人", image: null });
  });

  test("登録したあとの名前の変更でも、長すぎる名前は受け付けない", async () => {
    const cookie = cookieOf(await signUp());
    expect((await post("/auth/update-user", { name: "あ".repeat(31) }, { Cookie: cookie })).status).toBe(400);
  });

  test("ほかのサイトからの登録は受け付けない", async () => {
    expect((await signUp({}, { Origin: "https://evil.example", Cookie: "a=b" })).status).toBe(403);
    expect(await db.$count(users)).toBe(1);
  });

  test("本番では、同じ回線から1時間に10回までにする", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      const auth = createAuth(db);
      app = createApp(() => auth, () => db);
      const from = async (ip: string) => (await signUp({ password: "short" }, { "CF-Connecting-IP": ip })).status;
      for (let i = 0; i < 10; i++) expect(await from("203.0.113.1")).toBe(400);
      expect(await from("203.0.113.1")).toBe(429);
      expect(await from("203.0.113.2")).toBe(400);
      vi.setSystemTime(Date.now() + 50 * 60 * 1000);
      expect(await from("203.0.113.1")).toBe(429);
      vi.setSystemTime(Date.now() + 11 * 60 * 1000);
      expect(await from("203.0.113.1")).toBe(400);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("setUser", () => {
  test("パスワードを変えると、前のパスワードとログイン中の端末は使えなくなる", async () => {
    const cookie = cookieOf(await signIn());
    expect(await setUser(db, { email: " OWNER@example.com ", password: "another-long-password" })).toBe("updated");
    expect((await me(cookie)).status).toBe(401);
    expect((await signIn()).status).toBe(401);
    expect((await signIn("another-long-password")).status).toBe(200);
    const [user] = await db.select().from(users).where(eq(users.email, EMAIL));
    expect(user.name).toBe("持ち主");
  });

  test("短いパスワードと、名前の無い新規作成は受け付けない", async () => {
    await expect(setUser(db, { email: EMAIL, password: "short" })).rejects.toThrow("12文字以上");
    await expect(setUser(db, { email: "new@example.com", password: PASSWORD })).rejects.toThrow("名前");
  });
});
