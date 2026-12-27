import { useEffect, useState } from "react";

type State<T> = { status: "loading" | "missing" | "failed" } | { status: "ready"; data: T };

/**
 * API から読む。画面に戻ってくるたびに読み直し、その間は前に読んだものを出しておく。
 * load はコンポーネントの外で作った関数を渡す(毎回作ると、読み込みを繰り返してしまう)。
 */
export function useLoad<A, T>(load: (arg: A) => Promise<T | null>, arg: A) {
  const [state, setState] = useState<State<T>>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let stopped = false;
    load(arg).then(
      (data) => {
        if (!stopped) setState(data === null ? { status: "missing" } : { status: "ready", data });
      },
      () => {
        // 通信できなくても、前に読んだものがあればそのまま見せる。
        if (!stopped) setState((previous) => (previous.status === "ready" ? previous : { status: "failed" }));
      },
    );
    return () => {
      stopped = true;
    };
  }, [load, arg, attempt]);

  const retry = () => {
    setState({ status: "loading" });
    setAttempt((count) => count + 1);
  };
  return { state, retry };
}
