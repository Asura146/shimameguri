/**
 * サーバの起動時に1回動く。設定が足りなければ起動を止める。
 * 自動更新はこれを起動の失敗として扱い、前の版に戻すので、ログインできない版が残らない。
 */
export function register() {
  if (process.env.NODE_ENV !== "production") return;
  const missing = ["DATABASE_URL", "BETTER_AUTH_SECRET", "BETTER_AUTH_URL"].filter((name) => !process.env[name]);
  if (missing.length > 0) {
    console.error(`環境変数が足りない: ${missing.join(", ")}`);
    process.exit(1);
  }
}
