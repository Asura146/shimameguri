import { useEffect, useState, useSyncExternalStore } from "react";

type State<T> =
  | { status: "loading" | "missing" | "failed" }
  /** stale は、読み直しに失敗して前の内容を出していること。 */
  | { status: "ready"; data: T; stale: boolean };

type Load<A, T> = (arg: A) => Promise<T | null>;

// 読み込みの関数ごとに、前の内容を捨てた回数を数える。隠れている画面も、次に出たときに気づける。
const generations = new Map<unknown, number>();
const listeners = new Set<() => void>();

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/** 保存や削除のあとに呼ぶ。その関数で前に読んだ内容を、どの画面でも出さないようにする。 */
export function discardLoaded(...loads: unknown[]) {
  for (const load of loads) generations.set(load, (generations.get(load) ?? 0) + 1);
  listeners.forEach((listener) => listener());
}

/**
 * API から読む。画面に戻ったときと、アプリが表に出たときに読み直し、その間は前に読んだものを出しておく。
 * load はコンポーネントの外で作った関数を渡す(毎回作ると、読み込みを繰り返してしまう)。
 */
export function useLoad<A, T>(load: Load<A, T>, arg: A) {
  const generation = useSyncExternalStore(
    subscribe,
    () => generations.get(load) ?? 0,
    () => 0,
  );
  const [loaded, setLoaded] = useState<{ generation: number; state: State<T> }>({
    generation,
    state: { status: "loading" },
  });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let stopped = false;
    load(arg).then(
      (data) => {
        if (stopped) return;
        setLoaded({ generation, state: data === null ? { status: "missing" } : { status: "ready", data, stale: false } });
      },
      () => {
        if (stopped) return;
        setLoaded(({ generation: previous, state }) => ({
          generation,
          state: previous === generation && state.status === "ready" ? { ...state, stale: true } : { status: "failed" },
        }));
      },
    );
    return () => {
      stopped = true;
    };
  }, [load, arg, generation, attempt]);

  useEffect(() => {
    const reload = () => {
      if (document.visibilityState === "visible") setAttempt((count) => count + 1);
    };
    document.addEventListener("visibilitychange", reload);
    return () => document.removeEventListener("visibilitychange", reload);
  }, []);

  const retry = () => {
    setLoaded(({ generation, state }) => ({
      generation,
      state: state.status === "ready" ? { ...state, stale: false } : { status: "loading" },
    }));
    setAttempt((count) => count + 1);
  };
  const state: State<T> = loaded.generation === generation ? loaded.state : { status: "loading" };
  return { state, retry };
}
