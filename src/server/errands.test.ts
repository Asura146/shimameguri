import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";
import { beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { createApp } from "./app";
import { createAuth } from "./auth";
import type { Database } from "./db";
import { users } from "./db/schema";
import { createTestDb } from "./db/test-db";

const ORIGIN = "http://localhost:3001";
const DAYS = ["2026-12-30", "2026-12-31"];

type User = { cookie: string; id: string };
type Event = Awaited<ReturnType<typeof createEvent>>;

let db: Database;
let app: ReturnType<typeof createApp>;
/** 頼む人、頼まれる人、もう1人のメンバー。 */
let owner: User;
let friend: User;
let third: User;
let mine: Event;
let theirs: Event;
let others: Event;
let group: string;
let circle: Awaited<ReturnType<typeof addCircle>>;
let item: Awaited<ReturnType<typeof addItem>>;

const send = (user: User, method: string, path: string, body?: unknown) =>
  app.request(`${ORIGIN}/api${path}`, {
    method,
    headers: { "Content-Type": "application/json", Origin: ORIGIN, Cookie: user.cookie },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const read = async (user: User, path: string) => (await send(user, "GET", path)).json();

const signUp = async (name: string): Promise<User> => {
  const body = { name, email: `${name}@example.com`, password: "correct-horse-battery" };
  const res = await send({ cookie: "", id: "" }, "POST", "/auth/sign-up/email", body);
  const cookie = res.headers
    .getSetCookie()
    .map((value) => value.split(";")[0])
    .join("; ");
  return { cookie, id: (await res.json()).user.id };
};

const createEvent = async (user: User, dates = DAYS) => {
  const [template] = await read(user, "/event-templates");
  const id = crypto.randomUUID();
  const days = dates.map((date) => ({ date, budget: null }));
  const values = { name: "冬コミ", venue: "", memo: "", templateId: template.id, budget: null, days };
  expect((await send(user, "POST", "/events", { id, ...values })).status).toBe(201);
  const dayIds: string[] = (await read(user, `/events/${id}`)).days.map((day: { id: string }) => day.id);
  return { id, path: `/events/${id}`, dayIds };
};
const addCircle = async (user: User, event: Event, name: string, spaceRaw = "", day = 0) => {
  const id = crypto.randomUUID();
  const exhibits = [{ dayId: event.dayIds[day], spaceRaw, visitOrder: null, memo: "秘密" }];
  expect((await send(user, "POST", `${event.path}/circles`, { id, name, authors: [], exhibits })).status).toBe(201);
  const saved = await read(user, `${event.path}/circles/${id}`);
  return { id, exhibitId: saved.exhibits[0].id as string };
};
const addItem = async (user: User, event: Event, exhibitId: string) => {
  const values = { exhibitId, title: "新刊", kind: "new", price: 500, qty: 2, priority: "must" };
  const ids = { id: crypto.randomUUID(), purchaseId: crypto.randomUUID() };
  expect((await send(user, "POST", `${event.path}/items`, { ...values, ...ids })).status).toBe(201);
  return { ...ids, values };
};

const terms = { qty: 2, maxPrice: 1200, fallback: "give_up" };
const request = async (to = friend, purchaseId = item.purchaseId) => {
  const id = crypto.randomUUID();
  const res = await send(owner, "POST", `${mine.path}/errands`, { id, purchaseId, groupId: group, assigneeId: to.id, ...terms });
  return { id, status: res.status };
};
const answer = (id: string, accept: boolean, version = 1, user = friend) =>
  send(user, "PUT", `/errands/${id}/answer`, { accept, version });
const accepted = async (to = friend, event = theirs) => {
  const { id, status } = await request(to);
  expect(status).toBe(201);
  const [{ version }] = (await read(to, `${event.path}/errands`)).filter((errand: { id: string }) => errand.id === id);
  expect((await answer(id, true, version, to)).status).toBe(200);
  return id;
};
const at = (minute: number) => new Date(Date.UTC(2026, 11, 30, 1, minute)).toISOString();
const buy = (user: User, id: string, paidAmount = 1000, minute = 0) =>
  send(user, "PUT", `/errands/${id}/record`, { status: "bought", paidAmount, recordedAt: at(minute), seen: [] });
const myRecord = (status: string, paidAmount: number | null = null) =>
  send(owner, "PUT", `${mine.path}/purchases/${item.purchaseId}`, { status, paidAmount, recordedAt: at(0), seen: [] });
const purchases = () => read(owner, `${mine.path}/purchases`);
const purchase = async () => (await purchases())[0];
const received = (user = friend, event = theirs) => read(user, `${event.path}/errands`);
const cancel = (id: string) => send(owner, "DELETE", `${mine.path}/errands/${id}`);

beforeAll(async () => {
  vi.stubEnv("BETTER_AUTH_URL", ORIGIN);
  vi.stubEnv("BETTER_AUTH_SECRET", "test-only-3f9c1a7be2d84650b1c7e9a2d5f80364");
  db = await createTestDb();
  const dir = await mkdtemp(path.join(tmpdir(), "shimameguri-errands-"));
  const auth = createAuth(db);
  app = createApp(
    () => auth,
    () => db,
    () => dir,
  );
  return async () => {
    vi.unstubAllEnvs();
    await rm(dir, { recursive: true, force: true });
  };
});

beforeEach(async () => {
  await db.delete(users);
  owner = await signUp("owner");
  friend = await signUp("friend");
  third = await signUp("third");
  mine = await createEvent(owner);
  theirs = await createEvent(friend);
  others = await createEvent(third);
  group = crypto.randomUUID();
  await send(owner, "POST", "/groups", { id: group, name: "C109組", eventId: mine.id });
  await send(owner, "POST", `/groups/${group}/invites`, { days: 7 });
  const [{ token }] = await read(owner, `/groups/${group}/invites`);
  for (const [user, event] of [[friend, theirs], [third, others]] as const) {
    expect((await send(user, "POST", "/invites/accept", { token, eventId: event.id })).status).toBe(200);
  }
  circle = await addCircle(owner, mine, "しま屋", "東ア01a");
  item = await addItem(owner, mine, circle.exhibitId);
});

describe("頼む相手の候補", () => {
  const candidates = async () =>
    (await read(owner, `${mine.path}/purchases/${item.purchaseId}/candidates`)).map(
      ({ name, reason }: { name: string; reason: string }) => [name, reason],
    );

  test("同じサークル、同じブロック、その日に参加する人の順に並べる", async () => {
    expect(await candidates()).toEqual([["friend", "day"], ["third", "day"]]);
    await addCircle(third, others, "となり", "東ア55b");
    expect(await candidates()).toEqual([["third", "block"], ["friend", "day"]]);
    await addCircle(friend, theirs, "しま屋");
    expect(await candidates()).toEqual([["friend", "circle"], ["third", "block"]]);
  });

  test("その日に参加しない人は出さず、頼むこともできない", async () => {
    const oneDay = await createEvent(friend, [DAYS[1]]);
    await send(friend, "PUT", `/groups/${group}/share`, { eventId: oneDay.id });
    expect(await candidates()).toEqual([["third", "day"]]);
    expect((await request()).status).toBe(422);
  });

  test("共有された人は、候補を見られない", async () => {
    expect((await send(friend, "GET", `${mine.path}/purchases/${item.purchaseId}/candidates`)).status).toBe(404);
  });
});

describe("まとめて頼む", () => {
  const row = (purchaseId: string, qty = 1) => ({ id: crypto.randomUUID(), purchaseId, qty, maxPrice: 500 });
  const batch = (errands: object[], to = friend, user = owner) =>
    send(user, "POST", `${mine.path}/errands/batch`, { groupId: group, assigneeId: to.id, fallback: "contact", errands });

  test("同じ人に全部頼み、1つずつ返事ができる。送り直しても増えない", async () => {
    const second = await addItem(owner, mine, circle.exhibitId);
    const errands = [row(item.purchaseId, 3), row(second.purchaseId)];
    expect((await batch(errands)).status).toBe(201);
    expect((await batch(errands)).status).toBe(201);
    expect(await received()).toHaveLength(2);
    // まとめて頼んだものは、登録した順に並ぶ。
    const more = [await addItem(owner, mine, circle.exhibitId), await addItem(owner, mine, circle.exhibitId), await addItem(owner, mine, circle.exhibitId)];
    const rows = more.map(({ purchaseId }) => row(purchaseId));
    expect((await batch(rows.toReversed(), third)).status).toBe(201);
    expect((await received(third, others)).map(({ id }: { id: string }) => id)).toEqual(rows.map(({ id }) => id));
    expect((await answer(errands[0].id, true)).status).toBe(200);
    expect((await answer(errands[1].id, false)).status).toBe(200);
    const saved: { id: string }[] = await purchases();
    expect(saved.find(({ id }) => id === item.purchaseId)).toMatchObject({ qty: 3, errand: { requestStatus: "accepted", maxPrice: 500, fallback: "contact" } });
    expect(saved.find(({ id }) => id === second.purchaseId)).toMatchObject({ qty: 1, errand: { requestStatus: "declined" } });
  });

  test("1つでも頼めなければ、どれも頼まず、数量も変えない", async () => {
    const second = await addItem(owner, mine, circle.exhibitId);
    const otherDay = await addItem(owner, mine, (await addCircle(owner, mine, "2日目の店", "", 1)).exhibitId);
    const oneDay = await createEvent(friend, [DAYS[0]]);
    await send(friend, "PUT", `/groups/${group}/share`, { eventId: oneDay.id });
    // その日に参加しない人が混ざる。
    expect((await batch([row(second.purchaseId, 5), row(otherDay.purchaseId, 5)])).status).toBe(422);
    // ほかの人のイベントの購入が混ざる。
    const foreign = await addItem(third, others, (await addCircle(third, others, "よその店")).exhibitId);
    expect((await batch([row(second.purchaseId, 5), row(foreign.purchaseId)])).status).toBe(404);
    // もう頼んだものが混ざる。
    expect((await request(third)).status).toBe(201);
    expect((await batch([row(second.purchaseId, 5), row(item.purchaseId, 5)])).status).toBe(409);
    expect(await received(friend, oneDay)).toEqual([]);
    expect((await purchases()).map(({ qty }: { qty: number }) => qty)).toEqual([2, 2, 2]);
  });

  const versionsOf = (rows: { id: string }[]) => rows.map(({ id }) => ({ id, version: 1 }));
  const acceptAll = (errands: object[], user = friend) => send(user, "PUT", "/errands/accept", { errands });

  test("まとめて承諾でき、送り直しても変わらない", async () => {
    const second = await addItem(owner, mine, circle.exhibitId);
    const errands = [row(item.purchaseId), row(second.purchaseId)];
    await batch(errands);
    // 頼まれていない人と、頼んだ本人は承諾できない。
    expect((await acceptAll(versionsOf(errands), third)).status).toBe(404);
    expect((await acceptAll(versionsOf(errands), owner)).status).toBe(404);
    expect((await acceptAll([])).status).toBe(400);
    expect((await acceptAll(versionsOf(errands))).status).toBe(200);
    expect((await acceptAll(versionsOf(errands))).status).toBe(200);
    expect(await purchases()).toMatchObject([0, 1].map(() => ({ assigneeId: friend.id, errand: { requestStatus: "accepted" } })));
    expect((await buy(friend, errands[1].id)).status).toBe(200);
  });

  test("1つでも内容が変わったり取り消されたりしていたら、どれも承諾しない", async () => {
    const second = await addItem(owner, mine, circle.exhibitId);
    const errands = [row(item.purchaseId), row(second.purchaseId)];
    await batch(errands);
    const change = { qty: 9, maxPrice: 500, fallback: "contact", version: 1 };
    expect((await send(owner, "PUT", `${mine.path}/errands/${errands[1].id}`, change)).status).toBe(200);
    expect((await acceptAll(versionsOf(errands))).status).toBe(409);
    expect((await cancel(errands[1].id)).status).toBe(204);
    expect((await acceptAll([{ id: errands[0].id, version: 1 }, { id: errands[1].id, version: 2 }])).status).toBe(409);
    expect(await received()).toMatchObject([{ id: errands[0].id, requestStatus: "pending" }]);
  });

  test("空や重なりのある依頼と、持ち主でない人からの依頼は断る", async () => {
    expect((await batch([])).status).toBe(400);
    expect((await batch([row(item.purchaseId), row(item.purchaseId)])).status).toBe(400);
    expect((await batch([row(item.purchaseId)], third, friend)).status).toBe(403);
  });
});

describe("依頼と返事", () => {
  test("承諾すると受託者のイベントに出て、買った記録が依頼者の購入に残り、受け渡しまで通る", async () => {
    const { id } = await request();
    expect(await read(friend, "/errands/waiting")).toEqual([{ eventId: theirs.id, eventName: "冬コミ", count: 1 }]);
    const [errand] = await received();
    expect(errand).toMatchObject({
      id,
      requestStatus: "pending",
      requester: { id: owner.id, name: "owner" },
      qty: 2,
      maxPrice: 1200,
      fallback: "give_up",
      date: DAYS[0],
      circleName: "しま屋",
      item: { title: "新刊", price: 500 },
    });
    expect(JSON.stringify(errand)).not.toContain("秘密");
    // 承諾する前は記録できない。
    expect((await buy(friend, id)).status).toBe(403);

    expect((await answer(id, true)).status).toBe(200);
    expect(await read(friend, "/errands/waiting")).toEqual([]);
    expect(await purchase()).toMatchObject({ assigneeId: friend.id, errand: { id, requestStatus: "accepted", assignee: { name: "friend" } } });
    expect((await send(friend, "PUT", `/errands/${id}/handover`, { handedOver: true })).status).toBe(422);
    expect((await buy(friend, id)).status).toBe(200);
    expect(await purchase()).toMatchObject({ status: "bought", paidAmount: 1000 });
    expect((await send(friend, "PUT", `/errands/${id}/handover`, { handedOver: true })).status).toBe(200);
    expect(await purchase()).toMatchObject({ errand: { handedOver: true } });
    // 受託者の購入には写さない。
    expect(await read(friend, `${theirs.path}/purchases`)).toEqual([]);
  });

  test("同時に頼めるのは1人だけで、辞退されたらほかの人に頼める。送り直しても増えない", async () => {
    const { id } = await request();
    expect((await request(third)).status).toBe(409);
    const again = { id, purchaseId: item.purchaseId, groupId: group, assigneeId: friend.id, ...terms };
    expect((await send(owner, "POST", `${mine.path}/errands`, again)).status).toBe(201);
    expect(await received()).toHaveLength(1);

    expect((await answer(id, false)).status).toBe(200);
    expect(await received()).toEqual([]);
    expect(await purchase()).toMatchObject({ errand: { requestStatus: "declined" } });
    expect((await request(third)).status).toBe(201);
    expect(await purchase()).toMatchObject({ errand: { requestStatus: "pending", assignee: { name: "third" } } });
  });

  test("頼まれた本人のほかは返事も記録もできず、依頼者のほかのものは変えられない", async () => {
    const id = await accepted();
    expect((await answer(id, false, 1, third)).status).toBe(404);
    expect((await answer(id, false, 1, owner)).status).toBe(404);
    expect((await buy(third, id)).status).toBe(404);
    expect((await buy(owner, id)).status).toBe(404);
    expect((await send(third, "PUT", `/errands/${id}/handover`, { handedOver: true })).status).toBe(404);
    expect((await send(friend, "DELETE", `${mine.path}/errands/${id}`)).status).toBe(403);
    expect((await send(friend, "PUT", `${mine.path}/items/${item.id}`, { ...item.values, version: 1 })).status).toBe(403);
    // ほかのメンバーには、お使いの約束を見せない。
    expect((await read(third, `${mine.path}/purchases`))[0].errand).toBeNull();
    expect(await received(third, mine)).toEqual([]);
  });

  test("返事待ちの間は依頼者が買え、買ったら依頼は取り消される。承諾後は記録できない", async () => {
    const { id } = await request();
    expect((await myRecord("bought", 900)).status).toBe(200);
    expect(await purchase()).toMatchObject({ status: "bought", errand: null });
    expect((await answer(id, true)).status).toBe(409);
    expect((await request()).status).toBe(409);
  });

  test("承諾されたら依頼者は記録できず、取り消せばできる", async () => {
    const id = await accepted();
    expect((await myRecord("bought", 900)).status).toBe(403);
    expect((await cancel(id)).status).toBe(204);
    expect(await purchase()).toMatchObject({ assigneeId: owner.id, errand: null });
    expect(await received()).toMatchObject([{ requestStatus: "cancelled" }]);
    expect((await myRecord("bought", 900)).status).toBe(200);
  });
});

describe("頼んだあとの変更", () => {
  const change = (id: string, changes: object, version = 1) =>
    send(owner, "PUT", `${mine.path}/errands/${id}`, { ...terms, ...changes, version });
  const editItem = async (changes: object) => {
    const { version } = (await purchase()).item;
    return send(owner, "PUT", `${mine.path}/items/${item.id}`, { ...item.values, ...changes, version });
  };

  test("数量や上限を変えると返事待ちに戻り、古い内容のままでは承諾できない", async () => {
    const id = await accepted();
    expect((await change(id, {})).status).toBe(200);
    expect(await purchase()).toMatchObject({ errand: { requestStatus: "accepted" } });
    expect((await change(id, { qty: 3, maxPrice: 2000 })).status).toBe(200);
    expect(await purchase()).toMatchObject({ qty: 3, assigneeId: owner.id, errand: { requestStatus: "pending", maxPrice: 2000, version: 2 } });
    expect((await answer(id, true, 1)).status).toBe(409);
    expect((await answer(id, true, 2)).status).toBe(200);
  });

  test("頒布物の編集でも返事待ちに戻る。優先度だけなら承諾のまま", async () => {
    await accepted();
    expect((await editItem({ priority: "maybe" })).status).toBe(200);
    expect(await purchase()).toMatchObject({ errand: { requestStatus: "accepted" } });
    expect((await editItem({ price: 700 })).status).toBe(200);
    expect(await purchase()).toMatchObject({ errand: { requestStatus: "pending", version: 2 } });
  });

  test("開催日が変わっても返事待ちに戻る", async () => {
    await accepted();
    const { version, name, authors, exhibits } = await read(owner, `${mine.path}/circles/${circle.id}`);
    const [{ id, spaceRaw, visitOrder, memo }] = exhibits;
    const moved = [{ id, spaceRaw, visitOrder, memo, dayId: mine.dayIds[1] }];
    expect((await send(owner, "PUT", `${mine.path}/circles/${circle.id}`, { version, name, authors, exhibits: moved })).status).toBe(200);
    expect(await received()).toMatchObject([{ requestStatus: "pending", date: DAYS[1] }]);
  });

  test("購入済になったら、変更も取り消しも辞退もできない", async () => {
    const id = await accepted();
    await buy(friend, id);
    expect((await change(id, { qty: 3 })).status).toBe(422);
    expect((await cancel(id)).status).toBe(422);
    expect((await answer(id, false)).status).toBe(422);
    expect((await editItem({ qty: 5 })).status).toBe(422);
    expect(await purchase()).toMatchObject({ qty: 2, item: { version: 1 } });
  });

  test("承諾済みのお使いがある頒布物・サークル・イベントは消せず、取り消せば消せる", async () => {
    const id = await accepted();
    const paths = [`${mine.path}/items/${item.id}`, `${mine.path}/circles/${circle.id}`, mine.path];
    for (const path of paths) expect((await send(owner, "DELETE", path)).status).toBe(422);
    expect((await send(friend, "DELETE", theirs.path)).status).toBe(422);
    await cancel(id);
    for (const path of paths) expect((await send(owner, "DELETE", path)).status).toBe(204);
  });

  test("返事待ちのまま受託者がイベントを消すと、依頼は取り消される", async () => {
    await request();
    expect((await send(friend, "DELETE", theirs.path)).status).toBe(204);
    expect(await purchase()).toMatchObject({ errand: null });
  });
});

describe("圏外で買った記録が遅れて届いたとき", () => {
  test("内容の変更のあとでも、購入済として残す", async () => {
    const id = await accepted();
    await send(owner, "PUT", `${mine.path}/errands/${id}`, { ...terms, qty: 5, version: 1 });
    expect((await buy(friend, id)).status).toBe(200);
    expect(await purchase()).toMatchObject({ status: "bought", paidAmount: 1000, assigneeId: friend.id, errand: { requestStatus: "accepted" } });
  });

  test("取り消しのあとでも残す。買っていない記録や、承諾していない人の記録は受け取らない", async () => {
    const { id: never } = await request(third);
    await cancel(never);
    expect((await buy(third, never)).status).toBe(403);

    const id = await accepted();
    await cancel(id);
    const soldOut = { status: "sold_out", paidAmount: null, recordedAt: at(0), seen: [] };
    expect((await send(friend, "PUT", `/errands/${id}/record`, soldOut)).status).toBe(403);
    expect((await buy(friend, id)).status).toBe(200);
    expect(await purchases()).toMatchObject([{ status: "bought", paidAmount: 1000, errand: { id, requestStatus: "accepted" } }]);
  });

  test("ほかの人に頼み直していたら、その依頼を取り消して残す", async () => {
    const id = await accepted();
    await cancel(id);
    const second = await accepted(third, others);
    expect((await buy(friend, id)).status).toBe(200);
    expect(await purchases()).toMatchObject([{ paidAmount: 1000, errand: { id } }]);
    // 取り消されたことは知らせるが、ほかの人の支払いは見せない。
    expect(await received(third, others)).toMatchObject([{ requestStatus: "cancelled", status: "planned", paidAmount: null }]);
    // 取り消された人も買っていたら、そちらの支払いも残す。
    expect((await buy(third, second, 1100)).status).toBe(200);
    expect(await purchases()).toMatchObject([
      { paidAmount: 1000, assigneeId: friend.id },
      { paidAmount: 1100, assigneeId: third.id, errand: { id: second } },
    ]);
  });

  test("依頼者も自分で買っていたら両方の支払いを残し、送り直しても増えない", async () => {
    const id = await accepted();
    await cancel(id);
    await myRecord("bought", 900);
    await buy(friend, id);
    await buy(friend, id);
    expect((await purchases()).map((row: { paidAmount: number }) => row.paidAmount)).toEqual([900, 1000]);

    // 押し間違いだったので戻して取り消すと、足した購入も消える。
    const undo = { status: "planned", paidAmount: null, recordedAt: at(1), seen: [at(0)] };
    expect((await send(friend, "PUT", `/errands/${id}/record`, undo)).status).toBe(200);
    expect((await cancel(id)).status).toBe(204);
    expect(await purchases()).toMatchObject([{ paidAmount: 900 }]);
  });
});

describe("グループを抜けたとき", () => {
  const leave = (user: User) => send(user, "DELETE", `/groups/${group}/members/${user.id}`);

  test("承諾済みは残って記録でき、頼まれたものの画像も見られる。返事待ちは取り消される", async () => {
    const imageId = crypto.randomUUID();
    const picture = await sharp({ create: { width: 60, height: 30, channels: 3, background: "#c33" } }).jpeg().toBuffer();
    const put = (id: string, kind: string, targetId: string) =>
      app.request(`${ORIGIN}/api${mine.path}/images/${id}?kind=${kind}&targetId=${targetId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/octet-stream", Origin: ORIGIN, Cookie: owner.cookie },
        body: new Uint8Array(picture),
      });
    expect((await put(imageId, "menu", circle.exhibitId)).status).toBe(200);
    const unrelated = await addCircle(owner, mine, "別の店");
    const unrelatedImage = crypto.randomUUID();
    expect((await put(unrelatedImage, "menu", unrelated.exhibitId)).status).toBe(200);

    const id = await accepted();
    const second = await addItem(owner, mine, unrelated.exhibitId);
    const pending = await request(third, second.purchaseId);
    expect((await leave(friend)).status).toBe(204);
    expect((await leave(third)).status).toBe(204);

    expect(await received(third, others)).toEqual([]);
    expect((await answer(pending.id, true, 1, third)).status).toBe(409);
    expect(await received()).toMatchObject([{ id, requestStatus: "accepted", menuImageIds: [imageId] }]);
    expect((await send(friend, "GET", mine.path)).status).toBe(404);
    expect((await send(friend, "GET", `${mine.path}/images/${imageId}/full`)).status).toBe(200);
    expect((await send(friend, "GET", `${mine.path}/images/${unrelatedImage}/full`)).status).toBe(404);
    expect((await send(friend, "DELETE", `${mine.path}/images/${imageId}`)).status).toBe(404);
    expect((await buy(friend, id)).status).toBe(200);
  });

  test("依頼者が共有を替えるか、グループが消えても、取り消すのは返事待ちだけ", async () => {
    const id = await accepted();
    const second = await addItem(owner, mine, circle.exhibitId);
    await request(third, second.purchaseId);
    // 同じイベントを選び直しただけなら、変わらない。
    await send(owner, "PUT", `/groups/${group}/share`, { eventId: mine.id });
    expect(await received(third, others)).toHaveLength(1);
    const next = await createEvent(owner);
    await send(owner, "PUT", `/groups/${group}/share`, { eventId: next.id });
    expect(await received(third, others)).toEqual([]);
    expect((await send(owner, "DELETE", `/groups/${group}`)).status).toBe(204);
    expect(await received()).toMatchObject([{ id, requestStatus: "accepted" }]);
  });
});

describe("マップのピン", () => {
  const AT = { x: 0.25, y: 0.75 };
  const addPage = async (user: User, event: Event, dayId: string | null = null) => {
    const [mapId, pageId] = [crypto.randomUUID(), crypto.randomUUID()];
    expect((await send(user, "POST", `${event.path}/maps`, { id: mapId, name: "東", dayId, pageCount: 1 })).status).toBe(201);
    const picture = await sharp({ create: { width: 80, height: 40, channels: 3, background: "#fff" } }).png().toBuffer();
    const res = await app.request(`${ORIGIN}/api${event.path}/images/${pageId}?kind=map&targetId=${mapId}&pageNo=1`, {
      method: "PUT",
      headers: { "Content-Type": "application/octet-stream", Origin: ORIGIN, Cookie: user.cookie },
      body: new Uint8Array(picture),
    });
    expect(res.status).toBe(200);
    return pageId;
  };
  const pinPath = (event: Event, pageId: string, exhibitId = circle.exhibitId) => `${event.path}/pins/${pageId}/${exhibitId}`;
  const put = async (user: User, event: Event, pageId: string, exhibitId?: string) =>
    (await send(user, "PUT", pinPath(event, pageId, exhibitId), AT)).status;
  const pinsOf = async (user: User, event: Event) =>
    (await read(user, `${event.path}/maps`)).flatMap((map: { pages: { pins: object[] }[] }) => map.pages.flatMap(({ pins }) => pins));

  test("承諾したお使いの配置を、自分のマップに置いて外せる", async () => {
    const page = await addPage(friend, theirs);
    const { id } = await request();
    expect(await put(friend, theirs, page)).toBe(404);
    expect((await answer(id, true)).status).toBe(200);
    expect(await put(friend, theirs, page)).toBe(200);
    expect(await pinsOf(friend, theirs)).toEqual([{ exhibitId: circle.exhibitId, ...AT }]);
    // 頼まれていない配置と、頼まれていない人は置けない。
    const unrelated = await addCircle(owner, mine, "別の店");
    expect(await put(friend, theirs, page, unrelated.exhibitId)).toBe(404);
    expect(await put(third, others, await addPage(third, others))).toBe(404);
    // 依頼者にも、受託者のマップは変えられず、お使いのピンも見せない。
    expect((await send(owner, "DELETE", pinPath(theirs, page))).status).toBe(403);
    expect(await pinsOf(owner, theirs)).toEqual([]);
    // 自分のイベントの URL に、受託者のページの ID を入れても外せない。
    expect((await send(owner, "DELETE", pinPath(mine, page))).status).toBe(404);
    expect((await send(friend, "DELETE", pinPath(theirs, page))).status).toBe(204);
    expect(await pinsOf(friend, theirs)).toEqual([]);
  });

  test("開催日ごとのマップには、日付の同じ配置だけを置ける", async () => {
    await accepted();
    expect(await put(friend, theirs, await addPage(friend, theirs, theirs.dayIds[1]))).toBe(404);
    expect(await put(friend, theirs, await addPage(friend, theirs, theirs.dayIds[0]))).toBe(200);
  });

  test("内容が変わって返事待ちになると出なくなり、承諾し直すとまた出る", async () => {
    const id = await accepted();
    expect(await put(friend, theirs, await addPage(friend, theirs))).toBe(200);
    expect((await send(owner, "PUT", `${mine.path}/errands/${id}`, { ...terms, qty: 1, version: 1 })).status).toBe(200);
    expect(await pinsOf(friend, theirs)).toEqual([]);
    expect((await answer(id, true, 2)).status).toBe(200);
    expect(await pinsOf(friend, theirs)).toHaveLength(1);
    expect((await cancel(id)).status).toBe(204);
    expect(await pinsOf(friend, theirs)).toEqual([]);
  });
});
