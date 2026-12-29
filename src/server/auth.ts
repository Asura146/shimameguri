import { drizzleAdapter } from "@better-auth/drizzle-adapter";
import { betterAuth } from "better-auth";
import { APIError } from "better-auth/api";
import { PASSWORD_MAX, PASSWORD_MIN } from "./account-rules";
import { type Database, getDb } from "./db";
import * as schema from "./db/schema";
import type { EventRole } from "./group-rules";
import { userName } from "./users";

const DAY = 60 * 60 * 24;

/** 誰でも送れる値なので、画面を通さずに送られた長い名前や、使っていない画像の欄をDBに入れない。 */
function checkUser<T extends { name?: string; image?: string | null }>(user: T) {
  const name = userName.optional().safeParse(user.name);
  if (!name.success) throw new APIError("BAD_REQUEST", { message: name.error.issues[0].message });
  return { data: { ...user, ...(name.data && { name: name.data }), image: null } };
}

export function createAuth(db: Database) {
  return betterAuth({
    baseURL: process.env.BETTER_AUTH_URL,
    secret: process.env.BETTER_AUTH_SECRET,
    database: drizzleAdapter(db, { provider: "pg", schema, usePlural: true }),
    // 誰でも新規登録できる。メールは送れないので、アドレスが本人のものかは確かめていない。
    // アドレスだけを頼りに、招待や権限を渡さないこと。
    emailAndPassword: { enabled: true, minPasswordLength: PASSWORD_MIN, maxPasswordLength: PASSWORD_MAX },
    databaseHooks: {
      user: { create: { before: async (user) => checkUser(user) }, update: { before: async (user) => checkUser(user) } },
    },
    // 会場でログインし直さずに済むよう長くする。使っていれば、そのたびに延びる。
    session: { expiresIn: 90 * DAY, updateAge: DAY },
    // app は1つだけ動かすので、回数はメモリで数える。
    rateLimit: {
      enabled: process.env.NODE_ENV === "production",
      customRules: {
        "/sign-in/email": { window: 60, max: 5 },
        // 失敗も数える。同じ回線の仲間が続けて登録できる程度にしておく。
        "/sign-up/email": { window: 60 * 60, max: 10 },
      },
    },
    advanced: {
      // 既定ではテストのときだけ省かれる。テストでも本番と同じに確かめる。
      disableOriginCheck: false,
      database: { generateId: "uuid" },
      // Cloudflare が付ける、利用者の本当のアドレス。これが無いと全員がまとめて数えられる。
      ipAddress: { ipAddressHeaders: ["cf-connecting-ip"] },
    },
    telemetry: { enabled: false },
  });
}

export type Auth = ReturnType<typeof createAuth>;

/** ログインを確かめたあとの API で使える値。 */
export type UserEnv = {
  Variables: {
    user: Auth["$Infer"]["Session"]["user"];
    /** ログインしている端末ごとに違う。 */
    sessionId: string;
  };
};

/** イベントを開けると確かめたあとの API で使える値。 */
export type EventEnv = { Variables: UserEnv["Variables"] & { role: EventRole } };

let auth: Auth | undefined;

export const getAuth = () => (auth ??= createAuth(getDb()));
