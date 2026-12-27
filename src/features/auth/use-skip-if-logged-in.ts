import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { checkSession } from "./check-session";
import { saveCurrentUser } from "./current-user";

/** ログイン済みなら最初の画面へ移す。端末の記録だけが消えていて、ログインは続いていることがある。 */
export function useSkipIfLoggedIn() {
  const router = useRouter();
  useEffect(() => {
    let stopped = false;
    checkSession().then((user) => {
      if (stopped || !user || user === "unknown") return;
      saveCurrentUser(user);
      router.replace("/");
    });
    return () => {
      stopped = true;
    };
  }, [router]);
}
