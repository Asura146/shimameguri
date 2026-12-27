import { useState } from "react";
import { type Purchase, type PurchaseRecord, recordPurchase } from "./api";

/**
 * 購入状況と支払額の記録。onRecorded は記録できたあとに呼ぶ。読み直して、集計にも反映させる。
 */
export function useRecord(eventId: string, purchase: Purchase, onRecorded: () => void) {
  const { updatedAt } = purchase;
  // 読み直しが終わるまでは、記録した内容を出しておく。updatedAt が変われば、読み直したものに替わる。
  const [recorded, setRecorded] = useState<(PurchaseRecord & { before: string }) | null>(null);
  const { status, paidAmount } = recorded?.before === updatedAt ? recorded : purchase;
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");

  const record = async (change: PurchaseRecord) => {
    const previous = recorded;
    setError("");
    setSending(true);
    setRecorded({ ...change, before: updatedAt });
    const result = await recordPurchase(eventId, purchase.id, change);
    setSending(false);
    if ("error" in result) {
      setRecorded(previous);
      setError(result.error);
      return;
    }
    onRecorded();
  };

  return { status, paidAmount, sending, error, setError, record };
}
