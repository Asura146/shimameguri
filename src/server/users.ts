import { hashPassword } from "better-auth/crypto";
import { and, eq } from "drizzle-orm";
import * as z from "zod";
import { NAME_MAX, PASSWORD_MAX, PASSWORD_MIN } from "./account-rules";
import type { Database } from "./db";
import { accounts, sessions, users } from "./db/schema";

export const userName = z
  .string()
  .trim()
  .min(1, "名前が空になっている")
  .max(NAME_MAX, `名前は${NAME_MAX}文字以下にする`);

const input = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email("メールアドレスの形が正しくない")),
  name: userName.optional(),
  password: z
    .string()
    .min(PASSWORD_MIN, `パスワードは${PASSWORD_MIN}文字以上にする`)
    .max(PASSWORD_MAX, `パスワードは${PASSWORD_MAX}文字以下にする`),
});

/**
 * アカウントを作る。すでにあれば、パスワードを変えて、ログイン中の端末をすべてログアウトさせる。
 * 名前は、作るときだけ要る。
 */
export async function setUser(db: Database, values: z.input<typeof input>): Promise<"created" | "updated"> {
  const { email, name, password } = input.parse(values);
  const hash = await hashPassword(password);

  return db.transaction(async (tx) => {
    const [existing] = await tx.select({ id: users.id }).from(users).where(eq(users.email, email));
    if (!existing) {
      if (!name) throw new Error("新しく作るときは名前が要る");
      const [user] = await tx.insert(users).values({ email, name }).returning({ id: users.id });
      await tx
        .insert(accounts)
        .values({ userId: user.id, providerId: "credential", accountId: user.id, password: hash });
      return "created";
    }

    if (name) await tx.update(users).set({ name }).where(eq(users.id, existing.id));
    await tx
      .update(accounts)
      .set({ password: hash })
      .where(and(eq(accounts.userId, existing.id), eq(accounts.providerId, "credential")));
    await tx.delete(sessions).where(eq(sessions.userId, existing.id));
    return "updated";
  });
}
