import type { CurrentUser } from "./current-user";

/**
 * サーバに、いまもログインしているかを聞く。
 * 圏外やサーバの停止で分からないときは "unknown"。ログアウトとは区別し、会場で締め出さないようにする。
 */
export async function checkSession(request: typeof fetch = fetch): Promise<CurrentUser | null | "unknown"> {
  try {
    const res = await request("/api/me", { cache: "no-store" });
    if (res.status === 401) return null;
    return res.ok ? await res.json() : "unknown";
  } catch {
    return "unknown";
  }
}
