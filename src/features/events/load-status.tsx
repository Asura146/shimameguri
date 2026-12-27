import Link from "next/link";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";

/** 読み直しに失敗し、前に読んだ内容を出しているときの知らせ。 */
export function StaleNotice({ retry }: { retry: () => void }) {
  return (
    <Alert className="flex items-center justify-between gap-4 border-destructive py-1">
      <AlertDescription className="text-foreground">最新の内容を読めませんでした</AlertDescription>
      <Button variant="link" size="inline" onClick={retry}>
        もう一度読み込む
      </Button>
    </Alert>
  );
}

/** 読み込みが終わっていないときと、読めなかったときの表示。 */
export function LoadStatus({
  status,
  retry,
  target = "イベント",
  listHref = "/",
}: {
  status: "loading" | "missing" | "failed";
  retry: () => void;
  /** 読もうとしたものと、見つからないときに案内する一覧。 */
  target?: string;
  listHref?: string;
}) {
  if (status === "loading") return <p role="status">読み込んでいます…</p>;
  if (status === "missing") {
    return (
      <div className="flex flex-col gap-4">
        <h2 className="text-xl font-bold">{target}が見つかりません</h2>
        <p>消されたか、開く権限がありません。</p>
        <Link href={listHref} className={buttonVariants()}>
          {target}一覧へ
        </Link>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-4">
      <p role="alert">読み込めませんでした。電波のあるところで試してください。</p>
      <Button variant="outline" onClick={retry}>
        もう一度読み込む
      </Button>
    </div>
  );
}
