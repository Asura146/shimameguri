import * as z from "zod";
import { BUDGET_MAX } from "./event-rules";
import { PURCHASE_STATUSES } from "./item-rules";

/** 購入状況と支払額の記録。自分の購入と、頼まれたお使いで同じものを使う。 */
export const recordInput = z
  .object({
    status: z.enum(PURCHASE_STATUSES),
    /** 払った合計。買っていないのに支払額だけが残らないようにする。 */
    paidAmount: z.int().min(0).max(BUDGET_MAX).nullable(),
    /** 端末で記録した日時と、そのとき知っていた記録の日時。使い方は record-rules.ts を見る。 */
    recordedAt: z.iso.datetime(),
    seen: z.array(z.iso.datetime()).max(1000),
  })
  .refine(({ status, paidAmount }) => status === "bought" || paidAmount === null);
