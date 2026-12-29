import { expect, test } from "vitest";
import { balanceText, changeText, formatTime, historyOf } from "./labels";

test("残りの金額を、見ている人の側の言い方にする", () => {
  expect(balanceText({ balance: 1000, isAssignee: true })).toBe("1,000円を受け取る");
  expect(balanceText({ balance: 1000, isAssignee: false })).toBe("1,000円を渡す");
  expect(balanceText({ balance: -200, isAssignee: true })).toBe("200円を返す");
  expect(balanceText({ balance: -200, isAssignee: false })).toBe("200円を返してもらう");
  expect(balanceText({ balance: 0, isAssignee: true })).toBe("残りはありません");
});

test("支払額の変更を、前と後で出す", () => {
  const change = { statusBefore: "planned", amountBefore: null, statusAfter: "bought", amountAfter: 1000 } as const;
  expect(changeText(change)).toBe("購入なし → 1,000円");
  expect(changeText({ ...change, statusBefore: "bought", amountAfter: 0 })).toBe("支払額未入力 → 0円");
});

test("日時を、この端末の時刻で出す", () => {
  expect(formatTime(new Date(2026, 11, 30, 9, 5).toISOString())).toBe("12/30(水) 9:05");
});

test("履歴は新しい順に並べ、残っている精算は入れない", () => {
  const change = { id: "a", title: "新刊", statusBefore: "planned", amountBefore: null, statusAfter: "bought", amountAfter: 500 } as const;
  const settlement = { amount: 500, isRefund: false, settledAt: "2026-12-30T02:00:00.000Z", recordedById: null, cancelledById: null };
  const history = historyOf({
    changes: [{ ...change, createdAt: "2026-12-30T01:00:00.000Z" }],
    settlements: [
      { ...settlement, id: "b", cancelledAt: "2026-12-30T03:00:00.000Z" },
      { ...settlement, id: "c", cancelledAt: null },
    ],
  });
  expect(history.map(({ id }) => id)).toEqual(["b", "a"]);
});
