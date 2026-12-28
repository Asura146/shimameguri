import type * as PdfJs from "pdfjs-dist";
import { pageScale } from "./page-size";

/** scripts/copy-pdfjs.mjs が置いた場所。 */
const BASE = "/pdfjs";
/** 線と字の多いマップは PNG がきれいで小さい。写真のようなマップで大きくなりすぎるときは JPEG にする。 */
const PNG_BYTES_MAX = 8 * 1024 * 1024;

let library: Promise<typeof PdfJs> | undefined;

/** pdf.js は大きいので、マップを登録するときに初めて読む。 */
function loadLibrary() {
  library ??= (async () => {
    const pdfjs: typeof PdfJs = await import(/* turbopackIgnore: true */ `${BASE}/pdf.min.mjs`);
    pdfjs.GlobalWorkerOptions.workerSrc = `${BASE}/pdf.worker.min.mjs`;
    return pdfjs;
  })();
  // 電波が悪くて読めなかったときに、次にもう一度読めるようにする。
  library.catch(() => {
    library = undefined;
  });
  return library;
}

/** PDF を開いて read を呼び、終わったらメモリを空ける。 */
export async function withPdf<T>(file: Blob, read: (pdf: PdfJs.PDFDocumentProxy) => Promise<T>): Promise<T> {
  const pdfjs = await loadLibrary();
  const task = pdfjs.getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
    cMapUrl: `${BASE}/cmaps/`,
    standardFontDataUrl: `${BASE}/standard_fonts/`,
    wasmUrl: `${BASE}/wasm/`,
    iccUrl: `${BASE}/iccs/`,
  });
  try {
    return await read(await task.promise);
  } finally {
    await task.destroy();
  }
}

/** 開けなかった理由を、画面に出す文にする。 */
export function pdfError(error: unknown) {
  const name = error instanceof Error ? error.name : "";
  if (name === "PasswordException") return "パスワード付きの PDF は登録できません";
  if (name === "InvalidPDFException") return "PDF として読めません。会場マップの PDF を選んでください";
  return "PDF を開けませんでした。電波のあるところで、もう一度試してください";
}

const toBlob = (canvas: HTMLCanvasElement, type: string, quality?: number) =>
  new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("画像にできない"))), type, quality),
  );

/** 1ページを画像にする。pageNo は1から。 */
export async function renderPage(pdf: PdfJs.PDFDocumentProxy, pageNo: number): Promise<Blob> {
  const page = await pdf.getPage(pageNo);
  const { width, height } = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: pageScale(width, height) });
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.floor(viewport.width));
  canvas.height = Math.max(1, Math.floor(viewport.height));
  try {
    await page.render({ canvas, viewport, background: "#fff" }).promise;
    const png = await toBlob(canvas, "image/png");
    return png.size > PNG_BYTES_MAX ? await toBlob(canvas, "image/jpeg", 0.92) : png;
  } finally {
    // iPhone では、使い終えた Canvas のメモリがすぐには空かない。
    canvas.width = 0;
    canvas.height = 0;
    page.cleanup();
  }
}
