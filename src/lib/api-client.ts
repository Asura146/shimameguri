import { hc } from "hono/client";
import type { AppType } from "@/server/app";
import { GROUP_MEMBERS_MAX, INVITES_MAX } from "@/server/group-rules";

/** 会場では「つながっているのに返ってこない」ことが多いので、待つ時間に上限を付ける。 */
const TIMEOUT = 15_000;

export const { api } = hc<AppType>("/", {
  fetch: (input: RequestInfo | URL, init?: RequestInit) =>
    fetch(input, { ...init, signal: AbortSignal.timeout(TIMEOUT) }),
});

const OFFLINE = "通信できません。電波のあるところで試してください";

/** ほかのものとの関係で保存できないとき(422)の文。 */
const IN_USE: Record<string, string> = {
  イベント:
    "外した開催日に、サークルか会場マップが登録されています。先にサークルの開催日を変えるか、サークルや会場マップを削除してください",
  サークル:
    "外した配置に、頒布物かお品書きが登録されています。先に頒布物の開催日を変えるか、頒布物とお品書きを削除してください",
  グループ: `グループに入れるのは${GROUP_MEMBERS_MAX}人までです。グループを作った人に確かめてください`,
  取り込み: "自分のイベントに、同じ日付の開催日がありません。先に開催日を追加してください",
  頒布物: "お使いで購入済なので、頼んだ内容に関わるところは変えられません",
  お使い: "この内容では保存できません。もう購入済か、相手がグループを抜けたか、参加する日が変わっています。画面を開き直してください",
  招待リンク: `使える招待リンクは${INVITES_MAX}個までです。使わないものを取り消してください`,
};

const HAS_ERRAND =
  "承諾済みのお使いか、精算していない立替があるので、削除できません。買う前のものは、お使いの画面で取り消すと削除できます。購入済のものは、立替の記録として残ります";

/** target は「イベント」など、保存や削除をするもの。 */
function errorFor(status: number, target: string, action: string) {
  if (status === 422 && action === "削除") return target === "お使い" ? "購入済のお使いは取り消せません" : HAS_ERRAND;
  const errors: Record<number, string> = {
    400: "入力した内容を確かめてください",
    401: "ログインが切れています。ログインし直してください",
    403: "変更する権限がありません",
    404: `${target}が見つかりません。ほかの端末で消された可能性があります`,
    409: `${target}が、ほかの端末か前の保存で変わっています。画面を開き直してください`,
    422: IN_USE[target] ?? IN_USE.イベント,
  };
  return errors[status] ?? `${action}できませんでした。時間をおいて試してください`;
}

/**
 * アプリのサーバに、送り直しても通らないと断られたか。
 * 会場の Wi-Fi のログイン画面や、途中のサーバのエラー画面で、端末の記録を失わないように見分ける。
 */
export const isRefused = ({ headers, status }: { headers: Headers; status: number }) =>
  [400, 403, 404, 413].includes(status) && headers.get("Content-Type")?.includes("application/json") === true;

/** status は、サーバから断られたときだけ入る。 */
export type SaveResult = { id: string } | { error: string; status?: number };

/** 404 などは開いてよいかの確認が返し、型には出てこないので、応答は広い型で受ける。 */
export async function save(target: string, request: () => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>): Promise<SaveResult> {
  try {
    const res = await request();
    if (!res.ok) return { error: errorFor(res.status, target, "保存"), status: res.status };
    return (await res.json()) as { id: string };
  } catch {
    return { error: OFFLINE };
  }
}

/** 失敗したときだけ、画面に出す文を返す。すでに消えていたら成功とみなす。 */
export async function remove(target: string, request: () => Promise<{ ok: boolean; status: number }>): Promise<string | undefined> {
  try {
    const { ok, status } = await request();
    return ok || status === 404 ? undefined : errorFor(status, target, "削除");
  } catch {
    return OFFLINE;
  }
}
