import { beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { createApp } from "./app";
import { createAuth } from "./auth";
import type { Database } from "./db";
import { circles, purchases, users } from "./db/schema";
import { createTestDb } from "./db/test-db";

const ORIGIN = "http://localhost:3001";
const MISSING = "00000000-0000-4000-8000-000000000000";

let db: Database;
let app: ReturnType<typeof createApp>;
let owner: string;
let stranger: string;
let mine: Awaited<ReturnType<typeof createEvent>>;

const send = (cookie: string, method: string, path: string, body?: unknown) =>
  app.request(`${ORIGIN}/api${path}`, {
    method,
    headers: { "Content-Type": "application/json", Origin: ORIGIN, Cookie: cookie },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

const signUp = async (name: string) => {
  const res = await send("", "POST", "/auth/sign-up/email", {
    name,
    email: `${name}@example.com`,
    password: "correct-horse-battery",
  });
  return res.headers
    .getSetCookie()
    .map((cookie) => cookie.split(";")[0])
    .join("; ");
};

/** 2日開催のイベントに、両方の日に出るサークルを1つ登録する。 */
const createEvent = async (cookie: string) => {
  const [template] = await (await send(cookie, "GET", "/event-templates")).json();
  const id = crypto.randomUUID();
  const circleId = crypto.randomUUID();
  await send(cookie, "POST", "/events", {
    id,
    name: "冬コミ",
    venue: "",
    memo: "",
    templateId: template.id,
    budget: null,
    days: ["2026-12-30", "2026-12-31"].map((date) => ({ date, budget: null })),
  });
  const { days } = await (await send(cookie, "GET", `/events/${id}`)).json();
  const circle = {
    name: "しま屋",
    authors: [],
    exhibits: days.map((day: { id: string }) => ({ dayId: day.id, spaceRaw: "", visitOrder: null, memo: "" })),
  };
  expect((await send(cookie, "POST", `/events/${id}/circles`, { ...circle, id: circleId })).status).toBe(201);
  const { exhibits } = await (await send(cookie, "GET", `/events/${id}/circles/${circleId}`)).json();
  return { path: `/events/${id}`, circleId, circle, exhibits, exhibitIds: exhibits.map((e: { id: string }) => e.id) as string[] };
};

const input = (changes: object = {}) => ({
  id: crypto.randomUUID(),
  place: "東ア-01a",
  amount: 500,
  dayId: mine.exhibits[0].dayId as string | null,
  recordedAt: "2026-12-30T01:00:00.000Z",
  ...changes,
});
const post = (body: object, cookie = owner, path = mine.path) => send(cookie, "POST", `${path}/impulses`, body);
const create = async (changes: object = {}) => {
  const body = input(changes);
  expect((await post(body)).status).toBe(201);
  return body;
};
const list = async () => (await send(owner, "GET", `${mine.path}/impulses`)).json();
const values = (changes: object = {}) => ({
  place: "しま屋",
  amount: 700,
  dayId: mine.exhibits[0].dayId,
  exhibitId: null,
  itemId: null,
  version: 1,
  ...changes,
});
const put = (id: string, changes: object = {}, cookie = owner, path = mine.path) =>
  send(cookie, "PUT", `${path}/impulses/${id}`, values(changes));
/** 配置に頒布物を登録する。 */
const createItem = async (exhibitId: string) => {
  const item = { id: crypto.randomUUID(), purchaseId: crypto.randomUUID(), exhibitId, title: "新刊", kind: "new", price: 500, qty: 1, priority: "must" };
  expect((await send(owner, "POST", `${mine.path}/items`, item)).status).toBe(201);
  return item;
};

beforeAll(async () => {
  vi.stubEnv("BETTER_AUTH_URL", ORIGIN);
  vi.stubEnv("BETTER_AUTH_SECRET", "test-only-3f9c1a7be2d84650b1c7e9a2d5f80364");
  db = await createTestDb();
  const auth = createAuth(db);
  app = createApp(
    () => auth,
    () => db,
  );
  return () => vi.unstubAllEnvs();
});

beforeEach(async () => {
  await db.delete(users);
  await db.delete(circles);
  owner = await signUp("owner");
  stranger = await signUp("stranger");
  mine = await createEvent(owner);
});

describe("突発購入の記録", () => {
  test("場所と金額だけで記録でき、記録した順に並び、頒布物の購入とは混ざらない", async () => {
    const late = await create({ place: " しま屋 ", recordedAt: "2026-12-30T02:00:00.000Z" });
    const early = await create({ amount: 0 });
    const me = await (await send(owner, "GET", "/me")).json();
    const saved = { assigneeId: me.id, version: 1, exhibitId: null, itemId: null, imageId: null };
    expect(await list()).toEqual([
      { ...early, ...saved },
      { ...late, ...saved, place: "しま屋" },
    ]);
    expect(await (await send(owner, "GET", `${mine.path}/purchases`)).json()).toEqual([]);
  });

  test.each<[string, object]>([
    ["空白だけの場所", { place: " " }],
    ["負の金額", { amount: -1 }],
    ["金額なし", { amount: null }],
    ["日時なし", { recordedAt: undefined }],
  ])("%sは受け付けない", async (_label, changes) => {
    expect((await post(input(changes))).status).toBe(400);
    expect(await list()).toEqual([]);
  });

  test("送り直しても1件のままで、その間の編集も消さない", async () => {
    const body = input();
    const results = await Promise.all([post(body), post(body)]);
    expect(results.map((res) => res.status)).toEqual([201, 201]);
    expect((await put(body.id)).status).toBe(200);
    expect((await post(body)).status).toBe(201);
    expect(await list()).toMatchObject([{ id: body.id, place: "しま屋", amount: 700, version: 2 }]);
  });

  test("届く前に開催日が外されていても、日の無い購入として残す", async () => {
    await create({ dayId: MISSING });
    expect(await list()).toMatchObject([{ dayId: null, amount: 500 }]);
  });
});

describe("編集と紐づけ", () => {
  test("サークルと頒布物に紐づけ、外せる。開催日は配置に合わせ、頒布物の購入状況は変えない", async () => {
    const { id } = await create();
    const [, second] = mine.exhibits;
    const item = await createItem(second.id);
    expect((await put(id, { exhibitId: second.id, itemId: item.id })).status).toBe(200);
    expect(await list()).toMatchObject([{ exhibitId: second.id, itemId: item.id, dayId: second.dayId }]);
    const rows = await (await send(owner, "GET", `${mine.path}/purchases`)).json();
    expect(rows).toMatchObject([{ id: item.purchaseId, status: "planned", paidAmount: null }]);
    expect((await put(id, { version: 2 })).status).toBe(200);
    expect(await list()).toMatchObject([{ exhibitId: null, itemId: null, dayId: mine.exhibits[0].dayId }]);
  });

  test("頒布物を別の日の配置へ移すと、紐づけた購入もその日になる", async () => {
    const { id } = await create();
    const [first, second] = mine.exhibits;
    const { id: itemId, ...item } = await createItem(first.id);
    await put(id, { exhibitId: first.id, itemId });
    await send(owner, "PUT", `${mine.path}/items/${itemId}`, { ...item, exhibitId: second.id, version: 1 });
    expect(await list()).toMatchObject([{ exhibitId: second.id, itemId, dayId: second.dayId }]);
  });

  test("無い配置や、別の配置の頒布物には紐づけられない", async () => {
    const { id } = await create();
    const [first, second] = mine.exhibits;
    const item = await createItem(second.id);
    for (const changes of [{ exhibitId: MISSING }, { exhibitId: first.id, itemId: item.id }, { itemId: item.id }, { dayId: MISSING }]) {
      expect((await put(id, changes)).status).toBe(400);
    }
    expect(await list()).toMatchObject([{ place: "東ア-01a", version: 1 }]);
  });

  test("古い画面からの保存は 409 になり、消すともう無い", async () => {
    const { id } = await create();
    expect((await put(id)).status).toBe(200);
    expect((await put(id, { place: "古い画面" })).status).toBe(409);
    expect(await list()).toMatchObject([{ place: "しま屋" }]);
    expect((await send(owner, "DELETE", `${mine.path}/impulses/${id}`)).status).toBe(204);
    expect((await send(owner, "DELETE", `${mine.path}/impulses/${id}`)).status).toBe(404);
    expect((await put(id)).status).toBe(404);
  });
});

describe("紐づけた先を消したとき", () => {
  test("頒布物・サークルを消しても、払った記録は残る", async () => {
    const { id } = await create();
    const [, second] = mine.exhibits;
    const item = await createItem(second.id);
    await put(id, { exhibitId: second.id, itemId: item.id });
    expect((await send(owner, "DELETE", `${mine.path}/items/${item.id}`)).status).toBe(204);
    expect(await list()).toMatchObject([{ exhibitId: second.id, itemId: null, amount: 700 }]);
    expect((await send(owner, "DELETE", `${mine.path}/circles/${mine.circleId}`)).status).toBe(204);
    expect(await list()).toMatchObject([{ exhibitId: null, itemId: null, dayId: second.dayId, amount: 700 }]);
  });

  test("開催日を外すと日の無い購入として残り、イベントを消すと消える", async () => {
    await create();
    await send(owner, "DELETE", `${mine.path}/circles/${mine.circleId}`);
    const { template, days, ...event } = await (await send(owner, "GET", mine.path)).json();
    const res = await send(owner, "PUT", mine.path, { ...event, templateId: template.id, days: [days[1]] });
    expect(res.status).toBe(200);
    expect(await list()).toMatchObject([{ dayId: null, amount: 500 }]);
    expect((await send(owner, "DELETE", mine.path)).status).toBe(204);
    expect(await db.$count(purchases)).toBe(0);
  });
});

test("ほかの人の突発購入は見えず、自分のイベントを通しても触れない", async () => {
  const body = await create();
  const before = await list();
  const theirs = await createEvent(stranger);
  expect((await send(stranger, "GET", `${mine.path}/impulses`)).status).toBe(404);
  expect((await post(input(), stranger)).status).toBe(404);
  // すでにある ID や、ほかの人の配置を使う。
  expect((await post(body, stranger, theirs.path)).status).toBe(400);
  const own = input({ dayId: theirs.exhibits[0].dayId });
  expect((await post(own, stranger, theirs.path)).status).toBe(201);
  expect((await put(own.id, { exhibitId: mine.exhibitIds[0] }, stranger, theirs.path)).status).toBe(400);
  for (const path of [mine.path, theirs.path]) {
    expect((await put(body.id, {}, stranger, path)).status).toBe(404);
    expect((await send(stranger, "DELETE", `${path}/impulses/${body.id}`)).status).toBe(404);
  }
  expect(await list()).toEqual(before);
});
