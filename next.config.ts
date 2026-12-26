import type { NextConfig } from "next";

const nextConfig: NextConfig = {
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
