// アカウントを作る。すでにあれば、パスワードを変えて全端末をログアウトさせる。
//
//   手元    npm run user -- メールアドレス [名前]
//   サーバ  docker compose run --rm --no-deps migrate node set-user.cjs メールアドレス [名前]
//
// パスワードは引数にせず、聞かれてから入力する(コマンドの履歴に残さないため)。
import { createInterface } from "node:readline";
import { Writable } from "node:stream";
import { drizzle } from "drizzle-orm/node-postgres";
import { Client } from "pg";
import { ZodError } from "zod";
import * as schema from "./db/schema";
import { setUser } from "./users";

async function readPassword(): Promise<string> {
  // 入力した文字を画面に出さない。
  const silent = new Writable({ write: (_chunk, _encoding, done) => done() });
  const lines = createInterface({ input: process.stdin, output: silent, terminal: process.stdin.isTTY });
  lines.on("SIGINT", () => process.exit(130));
  if (process.stdin.isTTY) process.stderr.write("パスワード(12文字以上。画面には出ない): ");
  for await (const line of lines) {
    if (process.stdin.isTTY) process.stderr.write("\n");
    lines.close();
    return line;
  }
  throw new Error("パスワードが入力されていない");
}

async function main() {
  const [email, name] = process.argv.slice(2);
  if (!email) throw new Error("メールアドレスを指定する");
  const password = await readPassword();

  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    const result = await setUser(drizzle({ client, schema, casing: "snake_case" }), { email, name, password });
    console.log(result === "created" ? "アカウントを作った" : "パスワードを変え、全端末をログアウトさせた");
  } finally {
    await client.end();
  }
}

main().catch((error) => {
  console.error(error instanceof ZodError ? error.issues.map((issue) => issue.message).join("\n") : error);
  process.exit(1);
});
