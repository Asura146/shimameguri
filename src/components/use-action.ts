import { useState } from "react";
import type { SaveResult } from "@/lib/api-client";

/** 送信中かどうかと、失敗したときの文。成功したら done を呼ぶ。 */
export function useAction() {
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const run = async (action: () => Promise<SaveResult | string | undefined>, done: () => void) => {
    setError("");
    setSending(true);
    const result = await action();
    setSending(false);
    const failure = typeof result === "object" ? ("error" in result ? result.error : undefined) : result;
    if (failure) setError(failure);
    else done();
  };
  return { sending, error, run };
}
