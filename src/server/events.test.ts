import { beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { createApp } from "./app";
import { createAuth } from "./auth";
import type { Database } from "./db";
import { eventDays, eventMembers, events, users } from "./db/schema";
import { createTestDb } from "./db/test-db";

const ORIGIN = "http://localhost:3001";

let db: Database;
let app: ReturnType<typeof createApp>;
let owner: string;
let stranger: string;
let templateId: string;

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

const values = (changes: object = {}) => ({
  name: "冬コミ",
  venue: "東京ビッグサイト",
  memo: "",
  templateId,
  budget: 50000,
  days: [
    { date: "2026-12-30", budget: 30000 },
    { date: "2026-12-31", budget: null },
  ],
  ...changes,
});

/** 作るときの入力。id は毎回変わる。 */
const input = (changes: object = {}) => ({ id: crypto.randomUUID(), ...values(changes) });
/** 作ったばかりのイベントを編集するときの入力。 */
const edit = (changes: object = {}) => values({ version: 1, ...changes });

const create = async (cookie = owner, changes: object = {}): Promise<string> => {
  const res = await send(cookie, "POST", "/events", input(changes));
  expect(res.status).toBe(201);
  return (await res.json()).id;
};
const read = async (id: string, cookie = owner) => (await send(cookie, "GET", `/events/${id}`)).json();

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
  owner = await signUp("owner");
  stranger = await signUp("stranger");
  const templates = await (await send(owner, "GET", "/event-templates")).json();
  expect(templates.map((template: { name: string }) => template.name)).toEqual(["コミケ", "汎用"]);
  templateId = templates[0].id;
});

describe("作成と表示", () => {
  test("2日開催のイベントを作ると、日付の順に「n日目」が付く", async () => {
    const id = await create(owner, { days: input().days.toReversed() });
    expect(await read(id)).toEqual({
      id,
      name: "冬コミ",
      venue: "東京ビッグサイト",
      memo: "",
      budget: 50000,
      version: 1,
      role: "owner",
      inGroup: false,
      shared: null,
      template: {
        id: templateId,
        name: "コミケ",
        spacePattern: expect.any(String),
        hallLabels: ["東", "西", "南"],
        hasAbSide: true,
      },
      days: [
        { id: expect.any(String), date: "2026-12-30", budget: 30000, label: "1日目" },
        { id: expect.any(String), date: "2026-12-31", budget: null, label: "2日目" },
      ],
    });
  });

  test("一覧には開催日が付く", async () => {
    const id = await create();
    expect(await (await send(owner, "GET", "/events")).json()).toEqual([
      { id, name: "冬コミ", venue: "東京ビッグサイト", dates: ["2026-12-30", "2026-12-31"] },
    ]);
  });

  test.each<[string, object]>([
    ["空白だけの名前", { name: "  " }],
    ["長すぎる名前", { name: "あ".repeat(101) }],
    ["開催日なし", { days: [] }],
    ["同じ日付が2つ", { days: [{ date: "2026-12-30", budget: null }, { date: "2026-12-30", budget: null }] }],
    ["無い日付", { days: [{ date: "2026-02-30", budget: null }] }],
    ["桁の足りない年", { days: [{ date: "0026-12-30", budget: null }] }],
    ["マイナスの予算", { budget: -1 }],
    ["小数の予算", { budget: 0.5 }],
    ["大きすぎる予算", { budget: 100_000_000 }],
    ["無いテンプレート", { templateId: "00000000-0000-4000-8000-000000000000" }],
  ])("%sは受け付けない", async (_label, changes) => {
    expect((await send(owner, "POST", "/events", input(changes))).status).toBe(400);
    expect(await db.$count(events)).toBe(0);
    const id = await create();
    expect((await send(owner, "PUT", `/events/${id}`, edit(changes))).status).toBe(400);
    expect((await read(id)).name).toBe("冬コミ");
  });
});

describe("作成のやり直し", () => {
  test("同じ ID で続けて送っても、1件だけ作って同じ ID を返す", async () => {
    const body = input();
    const results = await Promise.all([1, 2].map(() => send(owner, "POST", "/events", body)));
    results.push(await send(owner, "POST", "/events", { ...body, days: body.days.toReversed() }));
    for (const res of results) {
      expect(res.status).toBe(201);
      expect(await res.json()).toEqual({ id: body.id });
    }
    expect([await db.$count(events), await db.$count(eventMembers), await db.$count(eventDays)]).toEqual([1, 1, 2]);
  });

  test.each<[string, object]>([
    ["名前", { name: "夏コミ" }],
    ["予算", { budget: null }],
    ["メモ", { memo: "追記" }],
    ["開催日の数", { days: [{ date: "2026-12-30", budget: 30000 }] }],
    ["日付", { days: [{ date: "2026-12-30", budget: 30000 }, { date: "2027-01-01", budget: null }] }],
    ["開催日の予算", { days: [{ date: "2026-12-30", budget: 50000 }, { date: "2026-12-31", budget: null }] }],
  ])("%sを直してから同じ ID で送ると 409 になり、前の内容のまま残る", async (_label, changes) => {
    const id = await create();
    const before = await read(id);
    expect((await send(owner, "POST", "/events", { ...input(changes), id })).status).toBe(409);
    expect(await read(id)).toEqual(before);
    expect(await db.$count(events)).toBe(1);
  });

  test("ほかの人のイベントの ID では作れず、そのイベントも変わらない", async () => {
    const id = await create();
    const before = await read(id);
    const res = await send(stranger, "POST", "/events", { ...input({ name: "乗っ取り" }), id });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "入力した内容を確かめてください" });
    expect(await read(id)).toEqual(before);
    expect((await send(stranger, "GET", `/events/${id}`)).status).toBe(404);
  });

  test("ID が無ければ受け付けない", async () => {
    expect((await send(owner, "POST", "/events", values())).status).toBe(400);
  });
});

describe("編集と削除", () => {
  test("開催日を足し引きしても、残した日の ID は変わらない", async () => {
    const id = await create();
    const [first, second] = (await read(id)).days;
    const days = [
      { date: "2026-12-29", budget: null },
      { id: second.id, date: "2027-01-02", budget: 1000 },
    ];
    expect((await send(owner, "PUT", `/events/${id}`, edit({ name: "冬", budget: null, days }))).status).toBe(200);
    const event = await read(id);
    expect(event).toMatchObject({ name: "冬", budget: null, version: 2 });
    expect(event.days).toEqual([
      { id: expect.any(String), date: "2026-12-29", budget: null, label: "1日目" },
      { id: second.id, date: "2027-01-02", budget: 1000, label: "2日目" },
    ]);
    expect(event.days[0].id).not.toBe(first.id);
  });

  test("2つの日の日付を入れ替えられる", async () => {
    const id = await create();
    const [first, second] = (await read(id)).days;
    const days = [
      { id: first.id, date: second.date, budget: null },
      { id: second.id, date: first.date, budget: null },
    ];
    expect((await send(owner, "PUT", `/events/${id}`, edit({ days }))).status).toBe(200);
    expect((await read(id)).days.map((day: { id: string }) => day.id)).toEqual([second.id, first.id]);
  });

  test("別のイベントの開催日は書き換えられず、途中まで変わることもない", async () => {
    const other = await create(stranger);
    const [day] = (await read(other, stranger)).days;
    const id = await create();
    const days = [{ id: day.id, date: "2030-01-01", budget: 1 }];
    expect((await send(owner, "PUT", `/events/${id}`, edit({ name: "変更", days }))).status).toBe(409);
    expect((await read(id)).name).toBe("冬コミ");
    expect((await read(id)).days).toHaveLength(2);
    expect((await read(other, stranger)).days[0]).toEqual(day);
  });

  test("ほかの端末で変わった後に、古い画面から保存しても何も変わらない", async () => {
    const id = await create();
    const opened = await read(id);
    const added = [...opened.days, { date: "2027-01-01", budget: null }].map(({ id, date, budget }) => ({ id, date, budget }));
    expect((await send(owner, "PUT", `/events/${id}`, edit({ name: "先に保存", days: added }))).status).toBe(200);
    const saved = await read(id);
    expect(saved.days).toHaveLength(3);

    const stale = edit({ name: "古い画面", version: opened.version, days: added.slice(0, 2) });
    expect((await send(owner, "PUT", `/events/${id}`, stale)).status).toBe(409);
    expect(await read(id)).toEqual(saved);
    expect((await send(owner, "PUT", `/events/${id}`, { ...stale, version: saved.version })).status).toBe(200);
  });

  test("version の無い保存は受け付けない", async () => {
    const id = await create();
    expect((await send(owner, "PUT", `/events/${id}`, values())).status).toBe(400);
  });

  test("消すと、開催日とメンバーも消える。ほかのイベントは残る", async () => {
    const id = await create();
    const other = await create();
    expect((await send(owner, "DELETE", `/events/${id}`)).status).toBe(204);
    expect((await send(owner, "GET", `/events/${id}`)).status).toBe(404);
    expect((await read(other)).days).toHaveLength(2);
    expect([await db.$count(eventDays), await db.$count(eventMembers)]).toEqual([2, 1]);
  });
});

describe("ほかの人のイベント", () => {
  test("一覧に出ない", async () => {
    await create();
    expect(await (await send(stranger, "GET", "/events")).json()).toEqual([]);
  });

  test.each(["GET", "PUT", "DELETE"])("%s は、無いイベントと同じ応答になり、何も変わらない", async (method) => {
    const id = await create();
    const before = await read(id);
    const body = method === "PUT" ? edit({ name: "乗っ取り" }) : undefined;
    const others = await send(stranger, method, `/events/${id}`, body);
    const missing = await send(stranger, method, "/events/00000000-0000-4000-8000-000000000000", body);
    expect([others.status, missing.status]).toEqual([404, 404]);
    expect(await others.json()).toEqual(await missing.json());
    expect(await read(id)).toEqual(before);
  });

  test("これから足す `/events/:eventId/…` の API も、メンバーでなければ先に拒否する", async () => {
    const id = await create();
    const res = await send(stranger, "GET", `/events/${id}/not-made-yet`);
    expect(await res.json()).toEqual({ error: "イベントが見つかりません" });
  });

  test("ログインしていなければ拒否する", async () => {
    const id = await create();
    for (const path of ["/events", `/events/${id}`, "/event-templates"]) {
      expect((await send("", "GET", path)).status).toBe(401);
    }
  });

  test("ID の形をしていなければ見つからない", async () => {
    expect((await send(owner, "GET", "/events/new")).status).toBe(404);
  });
});
