import { createECDH, randomBytes } from "node:crypto";
import { eq } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { createApp } from "./app";
import { createAuth } from "./auth";
import type { Database } from "./db";
import { pushSubscriptions, sessions, users } from "./db/schema";
import { createTestDb } from "./db/test-db";
import type { PushMessage } from "./notifications";
import type { SendPush } from "./push";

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
const cancel = (id: string) => send(owner, "DELETE", `${mine.path}/errands/${id}`);

/** 送ったもの。本物の通知のサービスには送らない。 */
const push = vi.fn<SendPush>();
const endpointOf = (name: string) => `https://fcm.googleapis.com/fcm/send/${name}`;
const subscription = (name: string) => {
  const curve = createECDH("prime256v1");
  curve.generateKeys();
  return { endpoint: endpointOf(name), p256dh: curve.getPublicKey("base64url"), auth: randomBytes(16).toString("base64url") };
};
const turnOn = async (user: User, name: string) => {
  expect((await send(user, "PUT", "/notifications", subscription(name))).status).toBe(200);
  push.mockClear();
};
const sent = () => push.mock.calls.map(([{ endpoint }, payload]) => ({ endpoint, ...(JSON.parse(payload) as PushMessage) }));
/** 通知は返事のあとに送るので、届くまで待つ。 */
const news = async (count = 1) => {
  await vi.waitFor(() => expect(push).toHaveBeenCalledTimes(count));
  const messages = sent();
  push.mockClear();
  return messages;
};
/** 送るはずのないものが、遅れて送られないことも確かめる。 */
const expectNoNews = async () => {
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(push).not.toHaveBeenCalled();
};

beforeAll(async () => {
  vi.stubEnv("BETTER_AUTH_URL", ORIGIN);
  vi.stubEnv("BETTER_AUTH_SECRET", "test-only-3f9c1a7be2d84650b1c7e9a2d5f80364");
  db = await createTestDb();
  const auth = createAuth(db);
  app = createApp(
    () => auth,
    () => db,
    undefined,
    undefined,
    push,
  );
  return () => vi.unstubAllEnvs();
});

beforeEach(async () => {
  await db.delete(users);
  push.mockReset().mockResolvedValue("sent");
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

describe("端末の登録", () => {
  test("オンにすると、その端末に1つ送って確かめられる", async () => {
    expect(await read(owner, "/notifications")).toMatchObject({ endpoint: null });
    expect((await send(owner, "PUT", "/notifications", subscription("phone"))).status).toBe(200);
    expect(await news()).toMatchObject([{ endpoint: endpointOf("phone"), title: "通知をオンにしました" }]);
    expect(await read(owner, "/notifications")).toMatchObject({ endpoint: endpointOf("phone") });
    expect(await read(friend, "/notifications")).toMatchObject({ endpoint: null });
  });

  test("ログインしていなければ使えない", async () => {
    const nobody = { cookie: "", id: "" };
    expect((await send(nobody, "GET", "/notifications")).status).toBe(401);
    expect((await send(nobody, "PUT", "/notifications", subscription("phone"))).status).toBe(401);
  });

  test("通知のサービスでない URL や、正しくない鍵は断る", async () => {
    const valid = subscription("phone");
    for (const wrong of [{ endpoint: "https://192.168.1.1/" }, { p256dh: "AAAA" }, { auth: "AAAA" }]) {
      expect((await send(owner, "PUT", "/notifications", { ...valid, ...wrong })).status).toBe(400);
    }
    expect(push).not.toHaveBeenCalled();
  });

  test("同じ端末で別の人がオンにすると、前の人の分は届かなくなる", async () => {
    await turnOn(owner, "shared");
    await turnOn(third, "shared");
    await accepted();
    await expectNoNews();
    expect(await read(owner, "/notifications")).toMatchObject({ endpoint: null });
  });

  test("ログアウトすると、その端末の登録が消える", async () => {
    await turnOn(owner, "phone");
    expect((await send(owner, "POST", "/auth/sign-out", {})).status).toBe(200);
    expect(await db.$count(pushSubscriptions)).toBe(0);
  });
});

describe("依頼者への知らせ", () => {
  beforeEach(() => turnOn(owner, "phone"));

  test("承諾を1回だけ知らせ、頼んだお使いの画面を開けるようにする", async () => {
    const { id } = await request();
    await expectNoNews();
    await answer(id, true);
    await answer(id, true);
    const url = `/events/${mine.id}/errands?tab=requested&day=${mine.dayIds[0]}`;
    expect(await news()).toEqual([
      { endpoint: endpointOf("phone"), title: "friendさんがお使いを承諾しました", body: "新刊(しま屋)", url, tag: `errand-${item.id}` },
    ]);
    await expectNoNews();
  });

  test("辞退を知らせる", async () => {
    const { id } = await request();
    await answer(id, false);
    expect(await news()).toMatchObject([{ title: "friendさんがお使いを辞退しました" }]);
  });

  test("まとめて承諾したものは、1つの通知にする", async () => {
    const second = await addItem(owner, mine, circle.exhibitId);
    const ids = [(await request()).id, (await request(friend, second.purchaseId)).id];
    const errands = ids.map((id) => ({ id, version: 1 }));
    expect((await send(friend, "PUT", "/errands/accept", { errands })).status).toBe(200);
    expect(await news()).toMatchObject([{ title: "friendさんがお使いを2件承諾しました", body: "新刊(しま屋) ほか1件" }]);
    expect((await send(friend, "PUT", "/errands/accept", { errands })).status).toBe(200);
    await expectNoNews();
  });

  test("購入と、支払額の変更を知らせる。同じ記録の送り直しでは知らせない", async () => {
    const id = await accepted();
    await news();
    await buy(friend, id, 1000);
    expect(await news()).toMatchObject([{ title: "friendさんが買いました", body: "新刊(しま屋)\n支払額 1,000円" }]);
    await buy(friend, id, 1000);
    await expectNoNews();
    await buy(friend, id, 1200, 1);
    expect(await news()).toMatchObject([{ title: "friendさんが支払額を変えました", body: "新刊(しま屋)\n支払額 1,200円" }]);
    await buy(friend, id, 1200, 2);
    await expectNoNews();
  });

  test("売切を知らせる", async () => {
    const id = await accepted();
    await news();
    const record = { status: "sold_out", paidAmount: null, recordedAt: at(0), seen: [] };
    expect((await send(friend, "PUT", `/errands/${id}/record`, record)).status).toBe(200);
    expect(await news()).toMatchObject([{ title: "friendさんから「売切」の連絡です", body: "新刊(しま屋)" }]);
  });

  test("取り消しを知らずに買った記録も知らせる", async () => {
    const id = await accepted();
    await news();
    expect((await cancel(id)).status).toBe(204);
    await buy(friend, id);
    expect(await news()).toMatchObject([{ title: "friendさんが買いました" }]);
  });

  test("自分で記録した購入や、断られた操作では知らせない", async () => {
    await myRecord("bought", 500);
    const { id } = await request();
    await answer(id, true, 99);
    await expectNoNews();
  });

  test("オフにすると届かない", async () => {
    expect((await send(owner, "DELETE", "/notifications")).status).toBe(204);
    await accepted();
    await expectNoNews();
  });

  test("ログインの期限が切れた端末には送らない", async () => {
    const { id } = await request();
    await db.update(sessions).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(sessions.userId, owner.id));
    await answer(id, true);
    await expectNoNews();
  });

  test("もう届かない端末の登録は消す", async () => {
    push.mockResolvedValue("gone");
    await accepted();
    await vi.waitFor(async () => expect(await db.$count(pushSubscriptions)).toBe(0));
  });

  test("送れなくても、承諾は成功し、登録も残す", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    push.mockRejectedValue(new Error("通知を送れない: 500"));
    await accepted();
    await vi.waitFor(() => expect(log).toHaveBeenCalled());
    expect(await db.$count(pushSubscriptions)).toBe(1);
    log.mockRestore();
  });
});
