import Link from "next/link";

/** 読み直しに失敗し、前に読んだ内容を出しているときの知らせ。 */
export function StaleNotice({ retry }: { retry: () => void }) {
  return (
    <div role="alert" className="flex items-center justify-between gap-4 rounded-xl border border-red-700 bg-white px-4 py-2">
      <span>最新の内容を読めませんでした</span>
      <button type="button" onClick={retry} className="min-h-11 shrink-0 font-bold text-accent">
        もう一度読み込む
      </button>
    </div>
  );
}

/** 読み込みが終わっていないときと、読めなかったときの表示。 */
export function LoadStatus({ status, retry }: { status: "loading" | "missing" | "failed"; retry: () => void }) {
  if (status === "loading") return <p role="status">読み込んでいます…</p>;
  if (status === "missing") {
    return (
      <div className="flex flex-col gap-4">
        <h2 className="text-xl font-bold">イベントが見つかりません</h2>
        <p>消されたか、開く権限がありません。</p>
        <Link href="/" className="flex min-h-12 items-center justify-center rounded-xl bg-accent font-bold text-white">
          イベント一覧へ
        </Link>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-4">
      <p role="alert">読み込めませんでした。電波のあるところで試してください。</p>
      <button type="button" onClick={retry} className="min-h-12 rounded-xl border border-foreground/40 bg-white font-bold">
        もう一度読み込む
      </button>
    </div>
  );
}
