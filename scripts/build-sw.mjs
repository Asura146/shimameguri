// next build のあとに動かし、public/sw.js を作る。
// Serwist の Next.js 用の仕組みは cacheComponents と一緒に使えないので、一覧だけ自前で作る。
import { createHash } from "node:crypto";
import { readdir, readFile, rm } from "node:fs/promises";
import path from "node:path";
import { build } from "esbuild";

/** 圏外でも開ける画面。誰が開いても同じ中身のもの(ビルド時に作られる画面)だけを書く。 */
const PAGES = { "/": "index", "/saved": "saved", "/offline": "offline" };
/** 端末への保存に時間がかかりすぎないようにする上限。 */
const MAX_TOTAL_MB = 5;

const hash = (content) => createHash("sha256").update(content).digest("hex").slice(0, 16);

async function files(dir) {
  const entries = await readdir(dir, { recursive: true, withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile() && !entry.name.endsWith(".map"))
    .map((entry) => path.join(entry.parentPath, entry.name))
    .sort();
}

await rm("public/sw.js", { force: true });
let total = 0;
const read = async (file) => {
  const content = await readFile(file);
  total += content.length;
  return content;
};

const precache = [];
for (const [url, name] of Object.entries(PAGES)) {
  // ビルド時に作られない画面なら、ここで失敗して気づける。
  precache.push({ url, revision: hash(await read(`.next/server/app/${name}.html`)) });
}
for (const file of await files("public")) {
  const url = `/${path.relative("public", file).split(path.sep).join("/")}`;
  // 通信できるときにしか使わない、マップの登録用のもの。
  if (url.startsWith("/pdfjs/")) continue;
  precache.push({ url, revision: hash(await read(file)) });
}
for (const file of await files(".next/static")) {
  // 名前に中身のハッシュが入っているが、入っていないものが混ざっても古くならないよう、同じく番号を付ける。
  const url = `/_next/static/${path.relative(".next/static", file).split(path.sep).join("/")}`;
  precache.push({ url: encodeURI(url), revision: hash(await read(file)) });
}

const megabytes = total / 1024 / 1024;
if (megabytes > MAX_TOTAL_MB) {
  throw new Error(`端末に保存する量が多すぎる: ${megabytes.toFixed(1)}MB(上限 ${MAX_TOTAL_MB}MB)`);
}

await build({
  entryPoints: ["src/sw/index.ts"],
  outfile: "public/sw.js",
  bundle: true,
  minify: true,
  target: ["safari16.4", "chrome111"],
  define: { PRECACHE: JSON.stringify(precache), "process.env.NODE_ENV": '"production"' },
});
console.log(`public/sw.js: ${precache.length}件、${megabytes.toFixed(2)}MB を端末に保存する`);
