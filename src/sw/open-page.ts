/** 画面の保存先と通信。テストで差し替えられるようにしている。 */
export type PageSources = {
  /** 端末に保存してある画面。無ければ undefined。 */
  saved: (pathname: string) => Promise<Response | undefined>;
  fromNetwork: () => Promise<Response>;
  /** 保存してある画面があるとき、通信を待つ時間(ミリ秒)。 */
  timeout: number;
};

/** 通信を待つ時間(ミリ秒)。 */
export const TIMEOUT = 3000;

export const OFFLINE_PAGE = "/offline";

/**
 * サーバまで届いていない応答。自宅のサーバが止まると、Nginx や Cloudflare が
 * エラー画面(502〜504、520〜530)を返すので、通信できないときと同じに扱う。
 */
const isUnreachable = (status: number) =>
  (status >= 502 && status <= 504) || (status >= 520 && status <= 530);

/**
 * アプリの中で画面を移るときのデータを取る。返ってこなければ見切りをつけて失敗にする。
 * 失敗すると Next.js が画面を開き直すので、保存してある画面に切り替わる。
 */
export async function openData(fromNetwork: () => Promise<Response>, timeout: number): Promise<Response> {
  const giveUp = new Promise<Response>((resolve) => setTimeout(() => resolve(Response.error()), timeout));
  return Promise.race([fromNetwork().catch(() => Response.error()), giveUp]);
}

/**
 * 画面を開く。通信できれば必ず新しいものを出し、できなければ保存してあるものを出す。
 * 会場では「つながっているのに返ってこない」ことが多いので、時間でも見切りをつける。
 */
export async function openPage(pathname: string, sources: PageSources): Promise<Response> {
  const saved = await sources.saved(pathname);
  const network = sources.fromNetwork().then(
    (response) => (isUnreachable(response.status) ? undefined : response),
    () => undefined,
  );

  // 保存してある画面が無ければ、遅くても通信を待つ。
  const giveUp = saved
    ? new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), sources.timeout))
    : network;
  const response = await Promise.race([network, giveUp]);

  return response ?? saved ?? (await sources.saved(OFFLINE_PAGE)) ?? Response.error();
}
