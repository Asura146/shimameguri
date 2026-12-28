// `npm run dev` と `npm run build` の前に動かし、pdf.js を public/pdfjs に置く。
// マップを登録するときにだけ使うので、画面の部品には混ぜず、圏外用に端末へ保存するものからも外す。
import { cp, mkdir, rm } from "node:fs/promises";

const from = "node_modules/pdfjs-dist";
const to = "public/pdfjs";

await rm(to, { recursive: true, force: true });
await mkdir(to, { recursive: true });
// 少し古い iPhone でも動くよう、legacy のほうを使う。
for (const name of ["pdf.min.mjs", "pdf.worker.min.mjs"]) await cp(`${from}/legacy/build/${name}`, `${to}/${name}`);
// 日本語の文字の対応表と、PDF に埋め込まれていないフォント、画像の読み取り。無いと文字や図が抜けるマップがある。
for (const name of ["cmaps", "standard_fonts", "wasm", "iccs"]) await cp(`${from}/${name}`, `${to}/${name}`, { recursive: true });
