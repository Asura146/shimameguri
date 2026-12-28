import type { MetadataRoute } from "next";
import { SHARE_PATH } from "@/features/import/shared";
import { IMAGE_TYPES } from "@/server/image-rules";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "しまめぐり",
    short_name: "しまめぐり",
    description: "同人誌即売会の買い物とお使いを管理するアプリ",
    lang: "ja",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#eceef0",
    theme_color: "#eceef0",
    // Android の共有メニューに出す。受け取るのは Service Worker(src/sw/index.ts)。
    share_target: {
      action: SHARE_PATH,
      method: "POST",
      enctype: "multipart/form-data",
      params: { title: "title", text: "text", url: "url", files: [{ name: "images", accept: [...IMAGE_TYPES] }] },
    },
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
      // Android が丸などに切り抜くためのもの。
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
