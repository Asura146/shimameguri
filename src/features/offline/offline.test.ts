import "fake-indexeddb/auto";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { LoadedEvent } from "@/features/circles/api";
import type { Errand, recordErrand } from "@/features/errands/api";
import type { sendImpulse } from "@/features/impulse/api";
import type { recordPurchase } from "@/features/purchases/api";
import { db } from "./db";
import { addImpulse, applyImpulses, applyPhotos, forgetPhoto } from "./impulses";
import { addRecord, applyRecords, countWaiting, discardRejected } from "./records";
import { forgetUser, readSavedCircle, readSavedCircles, readSavedEvents, refreshSaved, saveEvent } from "./saved-events";
import type { fetchImage, uploadImage } from "@/features/images/api";
import { saveImages } from "./saved-images";
import { sendWaiting, sendWaitingImpulses, sendWaitingPhotos } from "./sync";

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
    impulses: [],
    maps: [],
    errands: [],
    readAt: Date.now(),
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
  await db.impulses.clear();
  await db.photos.clear();
  await db.images.clear();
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

const snack = { place: "東ア-01a", amount: 300, dayId: "d1" };
/** 受け取った突発購入を、そのまま保存するサーバ。 */
const acceptImpulse = () =>
  vi.fn<typeof sendImpulse>(async (_eventId, input) => ({
    result: "saved",
    saved: { ...input, assigneeId: "u1", version: 1, exhibitId: null, itemId: null, imageId: null },
  }));
const impulseEntries = () => db.impulses.toArray();

test("圏外で記録した突発購入は一覧に出て、通信が戻ると同じ ID で送り、保存した内容にも残る", async () => {
  await saveEvent("u1", loaded());
  await addImpulse(me, snack);
  expect(await countWaiting("u1")).toBe(1);
  const shown = applyImpulses((await readSavedCircles("e1"))!, await impulseEntries());
  expect(shown.impulses).toMatchObject([snack]);

  const lost = vi.fn<typeof sendImpulse>(async () => ({ result: "failed" }));
  await sendWaitingImpulses("u1", lost);
  expect(await countWaiting("u1")).toBe(1);

  const send = acceptImpulse();
  await sendWaitingImpulses("u1", send);
  await sendWaitingImpulses("u1", send);
  expect(send).toHaveBeenCalledTimes(1);
  expect(send.mock.calls[0]).toEqual(lost.mock.calls[0]);
  expect(await countWaiting("u1")).toBe(0);
  await db.impulses.clear();
  expect((await readSavedCircles("e1"))!.impulses).toMatchObject([snack]);
});

test("同期の前に読み始めた一覧には足し、後で読んだ一覧に無ければ消されたとみなす", async () => {
  await addImpulse(me, snack);
  await sendWaitingImpulses("u1", acceptImpulse());
  const [entry] = await impulseEntries();
  const readAt = (time: number) => ({ ...loaded(), readAt: time });
  expect(applyImpulses(readAt(entry.syncedAt! - 1), [entry]).impulses).toHaveLength(1);
  expect(applyImpulses(readAt(entry.syncedAt! + 1), [entry]).impulses).toEqual([]);
  // 読んだ一覧にもあれば、二重に数えず、読んだほうを使う。
  const edited = { ...snack, id: entry.id, amount: 500 } as unknown as LoadedEvent["impulses"][number];
  expect(applyImpulses({ ...readAt(0), impulses: [edited] }, [entry]).impulses).toEqual([edited]);
});

test("同期待ちの突発購入は、記録した順に並ぶ", () => {
  const waiting = (id: string, minute: number) => ({ ...me, ...snack, id, recordedAt: at(minute), state: "waiting" as const });
  const { impulses } = applyImpulses(loaded(), [waiting("a", 9), waiting("b", 1)]);
  expect(impulses.map(({ id }) => id)).toEqual(["b", "a"]);
});

test("断られた突発購入は一覧に出さず、知らせを閉じるまで端末に残す", async () => {
  await addImpulse(me, snack);
  await sendWaitingImpulses("u1", async () => ({ result: "rejected" }));
  expect(await impulseEntries()).toMatchObject([{ ...snack, state: "rejected" }]);
  expect(applyImpulses(loaded(), await impulseEntries()).impulses).toEqual([]);
  await discardRejected("u1");
  expect(await impulseEntries()).toEqual([]);
});

test("前の版で保存した、突発購入の無い内容も読める", async () => {
  const { event, exhibits, purchases } = loaded();
  await db.events.put({ ...me, savedAt: 0, data: { event, exhibits, purchases } as LoadedEvent });
  expect((await readSavedCircles("e1"))!.impulses).toEqual([]);
  expect((await readSavedCircles("e1"))!.errands).toEqual([]);
  // 共有ができる前は、開けるのは持ち主だけだった。
  expect((await readSavedCircles("e1"))!.event).toMatchObject({ role: "owner", shared: null });
  await addImpulse(me, snack);
  await sendWaitingImpulses("u1", acceptImpulse());
  expect((await readSavedCircles("e1"))!.impulses).toHaveLength(1);
});

test("突発購入も、ログアウトで自分のものだけ消える", async () => {
  await addImpulse(me, snack);
  await addImpulse({ ...me, userId: "u2" }, snack);
  await forgetUser("u1");
  expect((await impulseEntries()).map(({ userId }) => userId)).toEqual(["u2"]);
});

const photo = () => new Blob(["写真"], { type: "image/jpeg" });
const upload = (result: "saved" | "rejected" | "failed" = "saved") =>
  vi.fn<typeof uploadImage>(async () => (result === "saved" ? { result } : { result, error: "" }));

test("突発購入の写真は、金額の記録が届いてから送り、一覧と保存した内容に残る", async () => {
  await saveEvent("u1", loaded());
  await addImpulse(me, snack, photo());
  expect(await countWaiting("u1")).toBe(2);
  const [{ id }] = await impulseEntries();
  const [{ imageId }] = await db.photos.toArray();
  const shown = applyPhotos(applyImpulses(loaded(), await impulseEntries()), await db.photos.toArray());
  expect(shown.impulses).toMatchObject([{ ...snack, imageId }]);

  const send = upload();
  await sendWaitingPhotos("u1", send);
  expect(send).not.toHaveBeenCalled();
  await sendWaitingImpulses("u1", acceptImpulse());
  await sendWaitingPhotos("u1", upload("failed"));
  expect(await countWaiting("u1")).toBe(1);
  await sendWaitingPhotos("u1", send);
  await sendWaitingPhotos("u1", send);
  expect(send).toHaveBeenCalledTimes(1);
  const [eventId, target, body] = send.mock.calls[0];
  expect([eventId, target, await body.text()]).toEqual(["e1", { id: imageId, kind: "impulse", targetId: id }, "写真"]);
  expect(await countWaiting("u1")).toBe(0);
  expect((await readSavedCircles("e1"))!.impulses).toMatchObject([{ id, imageId }]);
});

test("断られた写真は、知らせを閉じると中身も消える。金額の記録は残る", async () => {
  await addImpulse(me, snack, photo());
  await sendWaitingImpulses("u1", acceptImpulse());
  await sendWaitingPhotos("u1", upload("rejected"));
  expect(await db.photos.toArray()).toMatchObject([{ place: snack.place, state: "rejected" }]);
  await discardRejected("u1");
  expect([await db.photos.count(), await db.images.count(), (await impulseEntries()).length]).toEqual([0, 0, 1]);
});

test("編集の画面で写真を替えたら、前に付けた写真は送らない", async () => {
  await addImpulse(me, snack, photo());
  await sendWaitingImpulses("u1", acceptImpulse());
  await forgetPhoto((await impulseEntries())[0].id);
  const send = upload();
  await sendWaitingPhotos("u1", send);
  expect(send).not.toHaveBeenCalled();
  expect(await db.images.count()).toBe(0);
});

/** お品書きのある配置が2つで、頒布物があるのは ex1 だけ。 */
const withImages = (menus = ["m1", "m2"]) => {
  const data = loaded([purchase("p1", { item: { id: "i1", exhibitId: "ex1", title: "本", imageId: "item" } })]);
  data.exhibits[0].menuImageIds = menus;
  data.exhibits[1].menuImageIds = ["other"];
  data.exhibits[1].circle.iconImageId = "icon";
  return data;
};
const serve = () => vi.fn<typeof fetchImage>(async () => photo());
const savedKeys = async () => (await db.images.toArray()).map(({ imageId, size }) => `${imageId}/${size}`).toSorted();
const nothing = () => {};

test("頒布物のある配置のお品書きは原寸も、アイコンは小さいものだけ保存し、足りない分だけ読む", async () => {
  await saveEvent("u1", withImages());
  const progress = vi.fn();
  expect(await saveImages("u1", withImages(), progress, serve())).toBe(0);
  const item = ["item/full", "item/thumb"];
  expect(await savedKeys()).toEqual(["icon/thumb", ...item, "m1/full", "m1/thumb", "m2/full", "m2/thumb"]);
  expect(progress).toHaveBeenLastCalledWith(4, 4);

  const fetchOne = serve();
  await saveImages("u1", withImages(["m2", "m3"]), nothing, fetchOne);
  expect(fetchOne.mock.calls.map(([, imageId]) => imageId)).toEqual(["m3", "m3"]);
  expect(await savedKeys()).toEqual(["icon/thumb", ...item, "m2/full", "m2/thumb", "m3/full", "m3/thumb"]);
});

test("会場マップは全ページを原寸で、ほかの画像より先に保存する", async () => {
  const page = (imageId: string, pageNo: number) => ({ imageId, pageNo, width: 1, height: 1, pins: [] });
  const data = {
    ...withImages(["m1"]),
    maps: [{ id: "v1", name: "東", dayId: null, pageCount: 2, pages: [page("p1", 1), page("p2", 2)] }],
  };
  await saveEvent("u1", data);
  const fetchOne = serve();
  expect(await saveImages("u1", data, nothing, fetchOne)).toBe(0);
  expect(fetchOne.mock.calls.slice(0, 2).map(([, imageId, size]) => [imageId, size])).toEqual([["p1", "full"], ["p2", "full"]]);
  expect(await savedKeys()).toContain("p2/full");
  // サークルの画面からも、マップの位置へ行ける。
  expect((await readSavedCircle("e1/c1"))!.maps).toEqual(data.maps);
});

const asked = (changes: Partial<Errand> = {}) =>
  ({
    ...purchase("er1", { item: { id: "i9", exhibitId: "ex9", title: "頼まれた本", imageId: "asked-item" } }),
    eventId: "e9",
    requestStatus: "accepted",
    menuImageIds: ["asked-menu"],
    ...changes,
  }) as unknown as Errand;

test("お使いは圏外で記録でき、通信が戻るとお使いの ID で送って、保存した内容にも残る", async () => {
  await saveEvent("u1", { ...loaded(), errands: [asked()] });
  await addRecord({ ...me, isErrand: true }, asked(), bought);
  expect(applyRecords([asked()], [(await entry("er1"))!])[0]).toMatchObject(bought);

  const send = accept();
  const sendErrand = vi.fn<typeof recordErrand>(async (_id, { status, paidAmount, recordedAt }) => ({
    result: "saved",
    saved: { status, paidAmount, recordedAt },
  }));
  await sendWaiting("u1", send, sendErrand);
  expect(send).not.toHaveBeenCalled();
  expect(sendErrand).toHaveBeenCalledExactlyOnceWith("er1", expect.objectContaining(bought));
  const saved = (await readSavedCircles("e1"))!;
  expect(saved.errands).toMatchObject([bought]);
  expect(saved.purchases.every(({ status }) => status === "planned")).toBe(true);
});

test("承諾したお使いの画像は、依頼者のイベントから読んで保存する。返事待ちのものは読まない", async () => {
  const waiting = asked({ id: "er2", requestStatus: "pending", menuImageIds: ["waiting-menu"] });
  const data = { ...loaded([]), errands: [asked(), waiting] };
  await saveEvent("u1", data);
  const fetchOne = serve();
  expect(await saveImages("u1", data, nothing, fetchOne)).toBe(0);
  expect(new Set(fetchOne.mock.calls.map(([eventId]) => eventId))).toEqual(new Set(["e9"]));
  expect(await savedKeys()).toEqual(["asked-item/full", "asked-item/thumb", "asked-menu/full", "asked-menu/thumb"]);
  // もう一度保存しても、読み直さない。
  await saveImages("u1", data, nothing, fetchOne);
  expect(fetchOne).toHaveBeenCalledTimes(4);
});

test("途中で圏外になったら残りの枚数を返し、次は続きから読む", async () => {
  await saveEvent("u1", withImages());
  let left = 3;
  const flaky: typeof fetchImage = async () => {
    if (left-- === 0) throw new TypeError("Failed to fetch");
    return photo();
  };
  expect(await saveImages("u1", withImages(), nothing, flaky)).toBe(3);
  const fetchOne = serve();
  expect(await saveImages("u1", withImages(), nothing, fetchOne)).toBe(0);
  expect(fetchOne).toHaveBeenCalledTimes(4);
});

test("画像を読んでいる間にログアウトしたら、端末に残さない", async () => {
  await saveEvent("u1", withImages());
  await saveImages("u1", withImages(), nothing, async () => {
    await forgetUser("u1");
    return photo();
  });
  expect(await db.images.count()).toBe(0);
});

test("画像を保存し直しても、まだ送っていない写真は消えない", async () => {
  await saveEvent("u1", withImages());
  await addImpulse(me, snack, photo());
  await saveImages("u1", withImages(), nothing, serve());
  await sendWaitingImpulses("u1", acceptImpulse());
  const send = upload();
  await sendWaitingPhotos("u1", send);
  expect(send).toHaveBeenCalledTimes(1);
});
