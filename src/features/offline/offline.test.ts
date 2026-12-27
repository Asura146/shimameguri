import "fake-indexeddb/auto";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { LoadedEvent } from "@/features/circles/api";
import type { recordPurchase } from "@/features/purchases/api";
import { db } from "./db";
import { addRecord, applyRecords } from "./records";
import { forgetUser, readSavedCircle, readSavedCircles, readSavedEvents, refreshSaved, saveEvent } from "./saved-events";
import { sendWaiting } from "./sync";

const at = (minute: number) => new Date(Date.UTC(2026, 11, 30, 1, minute)).toISOString();
const purchase = (id: string, changes: object = {}) => ({
  id,
  status: "planned" as const,
  paidAmount: null,
  recordedAt: null as string | null,
  item: { id: `item-${id}`, exhibitId: "ex1", title: `本${id}` },
  ...changes,
});
/** 画面に要る項目だけを入れた、イベント1つ分の内容。 */
const loaded = (purchases = [purchase("p1"), purchase("p2")]) =>
  ({
    event: { id: "e1", name: "冬コミ", venue: "東京", days: [{ id: "d1", date: "2026-12-30", label: "1日目" }] },
    exhibits: [
      { id: "ex1", dayId: "d1", circle: { id: "c1", name: "しま屋", authors: [] } },
      { id: "ex2", dayId: "d1", circle: { id: "c2", name: "別の店", authors: [] } },
    ],
    purchases,
  }) as unknown as LoadedEvent;

const me = { userId: "u1", eventId: "e1" };
const bought = { status: "bought", paidAmount: 500 } as const;
const planned = { status: "planned", paidAmount: null } as const;
const entry = (id = "p1") => db.records.get(["u1", id]);
/** 受け取った記録を、そのまま保存するサーバ。 */
const accept = () =>
  vi.fn<typeof recordPurchase>(async (_eventId, _id, { status, paidAmount, recordedAt }) => ({
    result: "saved",
    saved: { status, paidAmount, recordedAt },
  }));

beforeEach(async () => {
  vi.stubGlobal("localStorage", { getItem: () => JSON.stringify({ id: "u1", name: "私" }) });
  await db.events.clear();
  await db.records.clear();
});
afterEach(() => vi.unstubAllGlobals());

test("圏外で記録すると一覧に反映され、通信が戻ると1回だけ送る", async () => {
  await saveEvent("u1", loaded());
  await addRecord(me, purchase("p1"), bought);
  const shown = applyRecords((await readSavedCircles("e1"))!.purchases, await db.records.toArray());
  expect(shown.map(({ status }) => status)).toEqual(["bought", "planned"]);

  await sendWaiting("u1", async () => ({ result: "failed" }));
  expect(await entry()).toMatchObject({ state: "waiting" });

  const send = accept();
  await sendWaiting("u1", send);
  await sendWaiting("u1", send);
  expect(send).toHaveBeenCalledTimes(1);
  expect(await entry()).toMatchObject({ state: "synced" });
  // 保存した内容にも残るので、同期済みの記録が片付いても戻らない。
  expect((await readSavedCircles("e1"))!.purchases[0]).toMatchObject(bought);
});

test("続けて記録したら最後のものだけを送り、前の記録の日時も伝える", async () => {
  await addRecord(me, purchase("p1", { recordedAt: at(0) }), bought);
  const first = (await entry())!;
  await addRecord(me, { ...purchase("p1"), recordedAt: first.recordedAt }, planned);
  const send = accept();
  await sendWaiting("u1", send);
  expect(send).toHaveBeenCalledTimes(1);
  const input = send.mock.calls[0][2];
  expect(input).toMatchObject({ status: "planned", seen: [at(0), first.recordedAt] });
  expect(input.recordedAt > first.recordedAt).toBe(true);
});

test("サーバがほかの端末の購入済を残したら、それに替わる", async () => {
  await addRecord(me, purchase("p1"), planned);
  await sendWaiting("u1", async () => ({ result: "saved", saved: { ...bought, recordedAt: at(5) } }));
  const [shown] = applyRecords([purchase("p1")], await db.records.toArray());
  expect(shown).toMatchObject({ ...bought, recordedAt: at(5) });
});

test("送っている間にもう一度記録したら、新しいほうを残して次に送る", async () => {
  await addRecord(me, purchase("p1"), bought);
  const first = (await entry())!.recordedAt;
  const send = accept();
  await sendWaiting("u1", async (...args) => {
    await addRecord(me, { ...purchase("p1"), recordedAt: first }, planned);
    return send(...args);
  });
  expect(await entry()).toMatchObject({ state: "waiting", status: "planned" });
  expect((await entry())!.seen).toContain(first);
});

test("断られた記録は、ほかの記録の同期を止めず、一覧にも反映しない", async () => {
  await addRecord(me, purchase("p1"), bought);
  await addRecord(me, purchase("p2"), bought);
  const send = accept();
  await sendWaiting("u1", async (eventId, id, input) => (id === "p1" ? { result: "rejected" } : send(eventId, id, input)));
  expect(await entry("p1")).toMatchObject({ state: "rejected", title: "本p1" });
  expect(await entry("p2")).toMatchObject({ state: "synced" });
  expect(applyRecords([purchase("p1")], await db.records.toArray())[0].status).toBe("planned");
});

test("同期済みの記録は、読んだ内容のほうが新しければ使わない", async () => {
  const synced = { ...me, purchaseId: "p1", title: "", ...bought, recordedAt: at(5), seen: [], state: "synced" as const };
  expect(applyRecords([purchase("p1", { recordedAt: at(1) })], [synced])[0].status).toBe("bought");
  expect(applyRecords([purchase("p1", { recordedAt: at(9) })], [synced])[0].status).toBe("planned");
});

test("読み直しで替えるのはダウンロード済みのイベントだけで、消えていたら端末からも消す", async () => {
  await refreshSaved("e1", loaded());
  expect(await readSavedCircles("e1")).toBeNull();
  await saveEvent("u1", loaded([]));
  await refreshSaved("e1", loaded());
  expect((await readSavedCircles("e1"))!.purchases).toHaveLength(2);
  await refreshSaved("e1", null);
  expect(await readSavedCircles("e1")).toBeNull();
});

test("保存した内容から、イベントの一覧とサークルの画面を作れる", async () => {
  expect(await readSavedEvents()).toBeNull();
  await saveEvent("u1", loaded());
  expect((await readSavedEvents())!.events).toEqual([{ id: "e1", name: "冬コミ", venue: "東京", dates: ["2026-12-30"] }]);
  const view = await readSavedCircle("e1/c1");
  expect(view!.circle).toMatchObject({ id: "c1", name: "しま屋", exhibits: [{ id: "ex1" }] });
  expect(view!.purchases).toHaveLength(2);
  expect((await readSavedCircle("e1/c2"))!.purchases).toEqual([]);
  expect(await readSavedCircle("e1/無い")).toBeNull();
});

test("ほかの人の内容は見えず、ログアウトで消えるのは自分のものだけ", async () => {
  await saveEvent("u2", loaded());
  await addRecord({ userId: "u2", eventId: "e1" }, purchase("p1"), bought);
  expect(await readSavedCircles("e1")).toBeNull();
  const send = accept();
  await sendWaiting("u1", send);
  expect(send).not.toHaveBeenCalled();
  await saveEvent("u1", loaded());
  await forgetUser("u1");
  expect((await db.events.toArray()).map(({ userId }) => userId)).toEqual(["u2"]);
  expect(await db.records.count()).toBe(1);
});
