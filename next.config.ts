import type { NextConfig } from "next";

// 開発サーバは localhost 以外からの読み込みを断る。スマホなどで開く URL は、
// ログインの許可(Better Auth が読む)と同じ環境変数から取る。
const devHosts = (process.env.BETTER_AUTH_TRUSTED_ORIGINS ?? "")
  .split(",")
  .filter(Boolean)
  .map((origin) => new URL(origin.trim()).hostname);

const nextConfig: NextConfig = {
  allowedDevOrigins: devHosts,
  // 本番用イメージに、動かすのに必要なファイルだけを入れる。
  output: "standalone",
  cacheComponents: true,
  // Service Worker が途中(Cloudflare など)に残ると、更新が端末に届かなくなる。
  headers: async () => [
    { source: "/sw.js", headers: [{ key: "Cache-Control", value: "no-cache" }] },
  ],
  partialPrefetching: true,
  reactCompiler: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
