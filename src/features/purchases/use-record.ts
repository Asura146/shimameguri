import { useState } from "react";
import { useCurrentUser } from "@/features/auth/current-user";
import { addRecord } from "@/features/offline/records";
import { syncRecords } from "@/features/offline/sync";
import type { Buying, PurchaseRecord } from "./api";

/** 続けて押したときに、入れ替わったボタンまで押してしまわないよう、記録のあとに待つ時間。 */
const GUARD = 400;

/**
 * 購入状況と支払額の記録。端末に記録してすぐ画面に出し、サーバへは裏で送る。
 * 記録した内容は useCircles などが重ねるので、purchase にそのまま反映される。
 * 頼まれたお使いなら isErrand を渡す。eventId は、どちらも自分のイベント。
 */
export function useRecord(eventId: string, purchase: Buying, isErrand = false) {
  const userId = useCurrentUser()?.id;
  const [recording, setRecording] = useState(false);
  const [error, setError] = useState("");

  const record = async (change: PurchaseRecord) => {
    if (!userId) return;
    setError("");
    setRecording(true);
    const guard = new Promise((resolve) => setTimeout(resolve, GUARD));
    try {
      await addRecord({ userId, eventId, isErrand }, purchase, change);
      void syncRecords();
    } catch {
      setError("この端末に記録できませんでした。空き容量を確かめてください");
    }
    await guard;
    setRecording(false);
  };

  return { recording, error, setError, record };
}
