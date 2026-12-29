import { beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { createApp } from "./app";
import { createAuth } from "./auth";
import type { Database } from "./db";
import { circles, items, purchases, users } from "./db/schema";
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

const values = (changes: object = {}) => ({
  exhibitId: mine.exhibitIds[0],
  title: "新刊",
  kind: "new",
  price: 500,
  qty: 2,
  priority: "must",
  ...changes,
});
const input = (changes: object = {}) => ({
  id: crypto.randomUUID(),
  purchaseId: crypto.randomUUID(),
  ...values(changes),
});
const create = async (changes: object = {}) => {
  const body = input(changes);
  expect((await send(owner, "POST", `${mine.path}/items`, body)).status).toBe(201);
  return body;
};
const list = async () => (await send(owner, "GET", `${mine.path}/purchases`)).json();
/** 端末の時計。記録のたびに1分進める。 */
let clock = Date.parse("2026-12-30T10:00:00.000Z");
const recordInput = (status: string, paidAmount: number | null = null, seen: string[] = []) => ({
  status,
  paidAmount,
  recordedAt: new Date((clock += 60_000)).toISOString(),
  seen,
});
/** 今の記録を見たうえで、新しく記録する。 */
const record = async (id: string, status: string, paidAmount: number | null = null) => {
  const saved = (await list()).find((row: { id: string }) => row.id === id);
  const input = recordInput(status, paidAmount, saved?.recordedAt ? [saved.recordedAt] : []);
  return send(owner, "PUT", `${mine.path}/purchases/${id}`, input);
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

describe("頒布物の登録", () => {
  test("自分が買うものとして、未購入で登録する", async () => {
    const { id, purchaseId } = await create({ title: " 新刊 " });
    const me = await (await send(owner, "GET", "/me")).json();
    expect(await list()).toEqual([
      {
        id: purchaseId,
        assigneeId: me.id,
        qty: 2,
        priority: "must",
        status: "planned",
        paidAmount: null,
        recordedAt: null,
        updatedAt: expect.any(String),
        errand: null,
        item: { id, exhibitId: mine.exhibitIds[0], title: "新刊", kind: "new", price: 500, imageId: null, version: 1 },
      },
    ]);
  });

  test("価格が分からなくても登録でき、登録した順に並ぶ", async () => {
    await create({ title: "B", price: null });
    await create({ title: "A", price: 0 });
    expect((await list()).map((row: { item: object }) => row.item)).toMatchObject([
      { title: "B", price: null },
      { title: "A", price: 0 },
    ]);
  });

  test.each<[string, object]>([
    ["空白だけのタイトル", { title: " " }],
    ["無い種別", { kind: "book" }],
    ["負の価格", { price: -1 }],
    ["高すぎる価格", { price: 1_000_000 }],
    ["0個", { qty: 0 }],
    ["無い優先度", { priority: "high" }],
    ["無い配置", { exhibitId: MISSING }],
  ])("%sは受け付けない", async (_label, changes) => {
    expect((await send(owner, "POST", `${mine.path}/items`, input(changes))).status).toBe(400);
    const { id } = await create();
    const before = await list();
    const res = await send(owner, "PUT", `${mine.path}/items/${id}`, { ...values(changes), version: 1 });
    expect(res.status).toBe(400);
    expect(await list()).toEqual(before);
  });

  test("同じ ID と内容なら1件だけ作り、内容が違えば 409 にして前のまま残す", async () => {
    const body = input();
    const results = await Promise.all([body, body].map((json) => send(owner, "POST", `${mine.path}/items`, json)));
    expect(results.map((res) => res.status)).toEqual([201, 201]);
    const before = await list();
    expect(before).toHaveLength(1);
    expect((await send(owner, "POST", `${mine.path}/items`, { ...body, qty: 3 })).status).toBe(409);
    expect(await list()).toEqual(before);
  });

  test("ほかの購入の ID では登録できず、頒布物だけが残ることもない", async () => {
    const { purchaseId } = await create();
    expect((await send(owner, "POST", `${mine.path}/items`, input({ purchaseId }))).status).toBe(400);
    expect(await db.$count(items)).toBe(1);
  });
});

describe("編集と削除", () => {
  test("内容・数量・優先度・開催日を直しても、購入状況と支払額は残る", async () => {
    const { id, purchaseId } = await create();
    expect((await record(purchaseId, "bought", 900)).status).toBe(200);
    const changed = { exhibitId: mine.exhibitIds[1], title: "既刊", kind: "old", price: 700 };
    const body = { ...values(changed), qty: 1, priority: "maybe", version: 1 };
    expect((await send(owner, "PUT", `${mine.path}/items/${id}`, body)).status).toBe(200);
    expect(await list()).toMatchObject([
      { id: purchaseId, qty: 1, priority: "maybe", status: "bought", paidAmount: 900, item: { ...changed, version: 2 } },
    ]);
  });

  test("古い画面からの保存は 409 になり、何も変わらない", async () => {
    const { id } = await create();
    const put = (title: string) => send(owner, "PUT", `${mine.path}/items/${id}`, { ...values({ title }), version: 1 });
    expect((await put("先に保存")).status).toBe(200);
    const saved = await list();
    expect((await put("古い画面")).status).toBe(409);
    expect(await list()).toEqual(saved);
  });

  test("消すと購入も消え、ほかは残る", async () => {
    const { id } = await create();
    const other = await create();
    expect((await send(owner, "DELETE", `${mine.path}/items/${id}`)).status).toBe(204);
    expect((await send(owner, "DELETE", `${mine.path}/items/${id}`)).status).toBe(404);
    expect((await list()).map((row: { id: string }) => row.id)).toEqual([other.purchaseId]);
    expect(await db.$count(purchases)).toBe(1);
  });
});

describe("購入の記録", () => {
  test("状況と支払額を記録し、未購入にも戻せる", async () => {
    const { purchaseId } = await create();
    for (const [status, paidAmount] of [["bought", 900], ["bought", null], ["sold_out", null], ["given_up", null], ["planned", null]] as const) {
      expect((await record(purchaseId, status, paidAmount)).status).toBe(200);
      expect((await list())[0]).toMatchObject({ status, paidAmount });
    }
  });

  test("買っていないものの支払額、負の支払額、無い状況は受け付けない", async () => {
    const { purchaseId } = await create();
    const before = await list();
    for (const [status, paidAmount] of [["planned", 900], ["sold_out", 0], ["bought", -1], ["done", null]] as const) {
      expect((await record(purchaseId, status, paidAmount)).status).toBe(400);
    }
    expect(await list()).toEqual(before);
    expect((await record(MISSING, "bought")).status).toBe(404);
    expect((await record("x", "bought")).status).toBe(404);
  });
});

describe("圏外で記録したものが遅れて届いたとき", () => {
  const put = (id: string, input: object) => send(owner, "PUT", `${mine.path}/purchases/${id}`, input);

  test("購入済は、それを知らずに記録した未購入では消えず、残した内容が返る", async () => {
    const { purchaseId } = await create();
    const bought = recordInput("bought", 900);
    await put(purchaseId, bought);
    const kept = { id: purchaseId, status: "bought", paidAmount: 900, recordedAt: bought.recordedAt };
    const res = await put(purchaseId, recordInput("planned"));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(kept);
    expect((await list())[0]).toMatchObject(kept);
    // 頒布物を編集しても、記録の新しさは変わらない。
    const [{ item }] = await list();
    await send(owner, "PUT", `${mine.path}/items/${item.id}`, { ...values({ qty: 3 }), version: item.version });
    expect((await list())[0]).toMatchObject(kept);
    // 購入済を見たうえでなら、未購入に戻せる。
    await put(purchaseId, recordInput("planned", null, [bought.recordedAt]));
    expect((await list())[0]).toMatchObject({ status: "planned", paidAmount: null });
  });

  test("先に記録したものが後から届いても、後の記録を残す", async () => {
    const { purchaseId } = await create();
    const early = recordInput("sold_out");
    const late = recordInput("bought", 900);
    await put(purchaseId, late);
    await put(purchaseId, early);
    expect((await list())[0]).toMatchObject({ status: "bought", paidAmount: 900, recordedAt: late.recordedAt });
  });

  test("同じ記録を送り直しても変わらず、日時の無い記録は受け付けない", async () => {
    const { purchaseId } = await create();
    const input = recordInput("bought", 900);
    await put(purchaseId, input);
    const before = await list();
    expect((await put(purchaseId, input)).status).toBe(200);
    expect(await list()).toEqual(before);
    expect((await put(purchaseId, { status: "planned", paidAmount: null })).status).toBe(400);
  });
});

describe("サークルとイベントを変えたとき", () => {
  const putCircle = (exhibits: object[]) =>
    send(owner, "PUT", `${mine.path}/circles/${mine.circleId}`, { ...mine.circle, exhibits, version: 1 });
  const kept = (index: number) => {
    const { id, dayId } = mine.exhibits[index];
    return { id, dayId, spaceRaw: "東ア-01a", visitOrder: null, memo: "" };
  };

  test("頒布物のある配置は外せず、サークルも変わらない。無い配置は外せる", async () => {
    await create();
    expect((await putCircle([kept(1)])).status).toBe(422);
    const circle = await (await send(owner, "GET", `${mine.path}/circles/${mine.circleId}`)).json();
    expect(circle).toMatchObject({ version: 1, exhibits: mine.exhibits });
    expect((await putCircle([kept(0)])).status).toBe(200);
    expect(await list()).toHaveLength(1);
  });

  test.each(["サークル", "イベント"])("%sを消すと、頒布物と購入も残らない", async (target) => {
    await create();
    const path = target === "サークル" ? `${mine.path}/circles/${mine.circleId}` : mine.path;
    expect((await send(owner, "DELETE", path)).status).toBe(204);
    expect([await db.$count(items), await db.$count(purchases)]).toEqual([0, 0]);
  });
});

describe("ほかの人のイベント", () => {
  test("メンバーでなければ見つからず、自分のイベントを通しても触れない", async () => {
    const { id, purchaseId } = await create();
    const before = await list();
    const theirs = await createEvent(stranger);
    const update = { ...values(), version: 1 };
    const paid = recordInput("bought", 1);
    for (const path of [mine.path, theirs.path]) {
      expect((await send(stranger, "PUT", `${path}/items/${id}`, { ...update, exhibitId: theirs.exhibitIds[0] })).status).toBe(404);
      expect((await send(stranger, "DELETE", `${path}/items/${id}`)).status).toBe(404);
      expect((await send(stranger, "PUT", `${path}/purchases/${purchaseId}`, paid)).status).toBe(404);
    }
    expect((await send(stranger, "GET", `${mine.path}/purchases`)).status).toBe(404);
    expect((await send(stranger, "POST", `${mine.path}/items`, input())).status).toBe(404);
    // 自分のイベントから、ほかの人の配置や、すでにある頒布物の ID を使う。
    expect((await send(stranger, "POST", `${theirs.path}/items`, input())).status).toBe(400);
    expect((await send(stranger, "POST", `${theirs.path}/items`, { ...input({ exhibitId: theirs.exhibitIds[0] }), id })).status).toBe(400);
    expect(await (await send(stranger, "GET", `${theirs.path}/purchases`)).json()).toEqual([]);
    expect(await list()).toEqual(before);
  });
});
