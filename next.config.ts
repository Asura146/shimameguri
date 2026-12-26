import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // 本番用イメージに、動かすのに必要なファイルだけを入れる。
  output: "standalone",
  cacheComponents: true,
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
