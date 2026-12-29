import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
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
const received = (user = friend, event = theirs) => read(user, `${event.path}/errands`);
const cancel = (id: string) => send(owner, "DELETE", `${mine.path}/errands/${id}`);

beforeAll(async () => {
  vi.stubEnv("BETTER_AUTH_URL", ORIGIN);
  vi.stubEnv("BETTER_AUTH_SECRET", "test-only-3f9c1a7be2d84650b1c7e9a2d5f80364");
  db = await createTestDb();
  const dir = await mkdtemp(path.join(tmpdir(), "shimameguri-settlements-"));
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


const UNDO = { status: "planned", paidAmount: null };
/** 前の記録を知ったうえで、直すか元に戻す。 */
const rerecord = async (id: string, change: object, minute: number) => {
  const { recordedAt } = (await received()).find((errand: { id: string }) => errand.id === id);
  const res = await send(friend, "PUT", `/errands/${id}/record`, { ...change, recordedAt: at(minute), seen: [recordedAt] });
  expect(res.status).toBe(200);
};
const accounts = (user = owner, event = mine) => read(user, `${event.path}/settlements`);
const settle = (balance: number, user = friend, id: string = crypto.randomUUID(), assigneeId = friend.id) =>
  send(user, "POST", "/settlements", { id, eventId: mine.id, assigneeId, balance });
const undo = (id: string, user = friend) => send(user, "DELETE", `/settlements/${id}`);
/** もう1つ頒布物を足して、friend が承諾する。 */
const acceptedMore = async (to = friend) => {
  const more = await addItem(owner, mine, circle.exhibitId);
  const { id } = await request(to, more.purchaseId);
  expect((await answer(id, true, 1, to)).status).toBe(200);
  return id;
};

describe("立替の集計", () => {
  test("相手ごとの立替額が支払額の合計と合い、2人に同じ金額が見える", async () => {
    const first = await accepted();
    const second = await acceptedMore();
    const others3 = await acceptedMore(third);
    expect(await accounts()).toEqual([]);
    await buy(friend, first, 1000);
    await buy(friend, second, 650);
    await buy(third, others3, 300);
    const all = await accounts();
    expect(all).toHaveLength(2);
    const sum = (await purchases()).reduce((total: number, row: { paidAmount: number }) => total + row.paidAmount, 0);
    expect(all.reduce((total: number, { paid }: { paid: number }) => total + paid, 0)).toBe(sum);
    const shared = { eventId: mine.id, assigneeId: friend.id, paid: 1650, settled: 0, balance: 1650, unknownPaid: 0 };
    expect(all.find(({ assigneeId }: { assigneeId: string }) => assigneeId === friend.id)).toMatchObject({
      ...shared,
      isAssignee: false,
      partner: { id: friend.id, name: "friend" },
    });
    const theirView = await accounts(friend, theirs);
    expect(theirView).toMatchObject([{ ...shared, isAssignee: true, partner: { id: owner.id, name: "owner" } }]);
    expect(theirView[0].items).toHaveLength(2);
    expect(JSON.stringify(theirView)).not.toMatch(/秘密|example\.com/);
  });

  test("売切と未購入は数えず、支払額が未入力のものは件数だけ数える", async () => {
    const id = await accepted();
    await acceptedMore();
    await send(friend, "PUT", `/errands/${id}/record`, { status: "sold_out", paidAmount: null, recordedAt: at(0), seen: [] });
    expect(await accounts()).toEqual([]);
    await rerecord(id, { status: "bought", paidAmount: null }, 1);
    expect(await accounts()).toMatchObject([{ paid: 0, unknownPaid: 1, balance: 0 }]);
  });

  test("ほかのメンバーには見せない", async () => {
    await buy(friend, await accepted());
    expect(await accounts(third, mine)).toEqual([]);
    expect(await accounts(third, others)).toEqual([]);
  });
});

describe("精算の記録", () => {
  test("どちらからでも精算でき、送り直しても、2人が同時に押しても1回だけになる", async () => {
    await buy(friend, await accepted());
    const id = crypto.randomUUID();
    expect((await settle(1000, friend, id)).status).toBe(201);
    expect((await settle(1000, friend, id)).status).toBe(201);
    expect((await settle(1000, owner)).status).toBe(409);
    expect(await accounts()).toMatchObject([
      { settled: 1000, balance: 0, settlements: [{ id, amount: 1000, isRefund: false, recordedById: friend.id, cancelledAt: null }] },
    ]);
    // 後から買った分は、差額として残る。
    await buy(friend, await acceptedMore(), 300);
    expect((await settle(300, owner)).status).toBe(201);
    expect(await accounts()).toMatchObject([{ paid: 1300, settled: 1300, balance: 0 }]);
  });

  test("画面を開いたあとに金額が変わっていたら断る", async () => {
    const id = await accepted();
    await buy(friend, id);
    await rerecord(id, { status: "bought", paidAmount: 1100 }, 1);
    expect((await settle(1000)).status).toBe(409);
    expect((await settle(0)).status).toBe(400);
    expect(await accounts()).toMatchObject([{ settled: 0, balance: 1100 }]);
  });

  test("精算したあとに金額を変えると、履歴と差額が残る", async () => {
    const id = await accepted();
    await buy(friend, id);
    await settle(1000);
    await rerecord(id, { status: "bought", paidAmount: 1200 }, 1);
    // 同じ金額の記録は、変更ではない。
    await rerecord(id, { status: "bought", paidAmount: 1200 }, 2);
    expect(await accounts()).toMatchObject([
      {
        paid: 1200,
        settled: 1000,
        balance: 200,
        changes: [
          { title: "新刊", statusBefore: "bought", amountBefore: 1000, statusAfter: "bought", amountAfter: 1200 },
          { statusBefore: "planned", amountBefore: null, statusAfter: "bought", amountAfter: 1000 },
        ],
      },
    ]);
  });

  test("もらい過ぎた分は返金として精算し、返すまで依頼者も受託者もイベントを消せない", async () => {
    const id = await accepted();
    await buy(friend, id);
    await settle(1000);
    await rerecord(id, UNDO, 1);
    expect((await cancel(id)).status).toBe(204);
    expect(await accounts()).toMatchObject([{ paid: 0, settled: 1000, balance: -1000, items: [] }]);
    expect(await accounts(friend, theirs)).toMatchObject([{ balance: -1000 }]);
    expect((await send(owner, "DELETE", mine.path)).status).toBe(422);
    expect((await send(friend, "DELETE", theirs.path)).status).toBe(422);
    expect((await settle(-1000, owner)).status).toBe(201);
    expect(await accounts()).toMatchObject([{ balance: 0, settlements: [{ amount: 1000, isRefund: true }, { isRefund: false }] }]);
    expect((await send(friend, "DELETE", theirs.path)).status).toBe(204);
    expect((await send(owner, "DELETE", mine.path)).status).toBe(204);
  });

  test("取り消すと残りの金額に戻り、取り消したことが残る", async () => {
    await buy(friend, await accepted());
    const id = crypto.randomUUID();
    await settle(1000, friend, id);
    expect((await undo(id, third)).status).toBe(404);
    expect((await undo(id, owner)).status).toBe(204);
    expect((await undo(id, friend)).status).toBe(204);
    expect(await accounts()).toMatchObject([
      { settled: 0, balance: 1000, settlements: [{ id, cancelledById: owner.id, cancelledAt: expect.any(String) }] },
    ]);
    expect((await settle(1000)).status).toBe(201);
  });

  test("関係のない人は精算できず、イベントがあることも分からない", async () => {
    await buy(friend, await accepted());
    expect((await settle(1000, third)).status).toBe(404);
    expect((await settle(1000, third, crypto.randomUUID(), third.id)).status).toBe(404);
    expect((await undo(crypto.randomUUID())).status).toBe(404);
  });
});

test("グループを抜けたあとも、立替が見えて精算できる", async () => {
  await buy(friend, await accepted());
  expect((await send(friend, "DELETE", `/groups/${group}/members/${friend.id}`)).status).toBe(204);
  expect(await accounts()).toMatchObject([{ balance: 1000 }]);
  expect(await accounts(friend, theirs)).toMatchObject([{ balance: 1000 }]);
  expect((await settle(1000)).status).toBe(201);
});

test("お使いを取り消したあとに届いた「購入済」も、履歴と立替に入る", async () => {
  const id = await accepted();
  await cancel(id);
  await myRecord("bought", 900);
  await buy(friend, id);
  expect(await accounts()).toMatchObject([
    { paid: 1000, changes: [{ statusBefore: "planned", amountBefore: null, statusAfter: "bought", amountAfter: 1000 }] },
  ]);
  // 二重に買った記録が消えても、履歴は残る。
  await settle(1000);
  await rerecord(id, UNDO, 1);
  await cancel(id);
  expect(await accounts(friend, theirs)).toMatchObject([{ balance: -1000, changes: [{ statusAfter: "planned" }, {}] }]);
});
