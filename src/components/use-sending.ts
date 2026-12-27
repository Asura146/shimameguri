import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

/** フォームの送信中かどうかと、送信後の移動。 */
export function useSending() {
  const router = useRouter();
  const [sending, setSending] = useState(false);

  // 応答を待つ間にほかの画面へ移っていたら、そこから勝手に移動させない。
  const visible = useRef(false);
  useEffect(() => {
    visible.current = true;
    return () => {
      visible.current = false;
    };
  }, []);

  /** 移動するときは送信中のままにして、画面が切り替わる前にもう一度押されるのを防ぐ。 */
  const leave = (href: string) => {
    if (visible.current) router.replace(href);
    else setSending(false);
  };
  return { sending, setSending, leave };
}
