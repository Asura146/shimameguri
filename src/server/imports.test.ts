import { beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { createApp } from "./app";
import { createAuth } from "./auth";
import type { Database } from "./db";
import { agentRuns, circles, exhibits, items, purchases, users } from "./db/schema";
import { createTestDb } from "./db/test-db";
import type { fetchPost } from "./oembed";

const ORIGIN = "http://localhost:3001";
const POST_URL = "https://x.com/shima_ko/status/1";
const POST = { text: "C109 2日目 東ア-01a", authorName: "しま子", xHandle: "shima_ko", truncated: false };

let db: Database;
let app: ReturnType<typeof createApp>;
let owner: string;
let stranger: string;
let eventId: string;
let day1: string;
let day2: string;
const readPost = vi.fn<typeof fetchPost>();

const send = (cookie: string, method: string, path: string, body?: unknown) =>
  app.request(`${ORIGIN}/api${path}`, {
    method,
    headers: { "Content-Type": "application/json", Origin: ORIGIN, Cookie: cookie },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

const signUp = async (name: string) => {
  const res = await send("", "POST", "/auth/sign-up/email", { name, email: `${name}@example.com`, password: "correct-horse-battery" });
  return res.headers
    .getSetCookie()
    .map((cookie) => cookie.split(";")[0])
    .join("; ");
};

const createEvent = async (cookie: string) => {
  const [comiket] = await (await send(cookie, "GET", "/event-templates")).json();
  const id = crypto.randomUUID();
  const days = ["2026-12-30", "2026-12-31"].map((date) => ({ date, budget: null }));
  const event = { id, name: "C109", venue: "", memo: "", templateId: comiket.id, budget: null, days };
  expect((await send(cookie, "POST", "/events", event)).status).toBe(201);
  const saved = await (await send(cookie, "GET", `/events/${id}`)).json();
  return { id, dayIds: saved.days.map((day: { id: string }) => day.id) as string[] };
};

const start = (input: object = {}, cookie = owner) =>
  send(cookie, "POST", `/events/${eventId}/imports`, { id: crypto.randomUUID(), url: "", text: "", ...input });
const draft = async (input: object = { text: "2日目 東ア-01a" }): Promise<string> => {
  const res = await start(input);
  expect(res.status).toBe(201);
  return (await res.json()).id;
};
const item = (changes: object = {}) => ({
  id: crypto.randomUUID(),
  purchaseId: crypto.randomUUID(),
  dayId: day2,
  title: "新刊",
  kind: "new",
  price: 1000,
  qty: 1,
  priority: "want",
  ...changes,
});
const fresh = (changes: object = {}) => ({
  circle: { kind: "new", id: crypto.randomUUID(), name: "しま屋", author: { name: "しま子", xHandle: "shima_ko" } },
  places: [{ dayId: day2, spaceRaw: "東ア-01a" }],
  items: [],
  prices: [],
  ...changes,
});
const confirm = (id: string, body: object, cookie = owner) =>
  send(cookie, "POST", `/events/${eventId}/imports/${id}/confirm`, body);
const get = async (path: string) => (await send(owner, "GET", `/events/${eventId}${path}`)).json();
const counts = async () => [await db.$count(circles), await db.$count(exhibits), await db.$count(items), await db.$count(purchases)];

beforeAll(async () => {
  vi.stubEnv("BETTER_AUTH_URL", ORIGIN);
  vi.stubEnv("BETTER_AUTH_SECRET", "test-only-3f9c1a7be2d84650b1c7e9a2d5f80364");
  db = await createTestDb();
  const auth = createAuth(db);
  app = createApp(
    () => auth,
    () => db,
    () => undefined,
    readPost,
  );
  return () => vi.unstubAllEnvs();
});

beforeEach(async () => {
  readPost.mockReset().mockResolvedValue(POST);
  await db.delete(users);
  await db.delete(circles);
  owner = await signUp("owner");
  stranger = await signUp("stranger");
  const event = await createEvent(owner);
  eventId = event.id;
  [day1, day2] = event.dayIds;
});

describe("下書きを作る", () => {
  test("URL から本文と投稿者を読み、場所と開催日を読み取る。本データは変わらない", async () => {
    const res = await start({ url: `${POST_URL}?s=20` });
    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({
      url: POST_URL,
      post: POST,
      parsed: {
        spaces: [{ date: "2026-12-31", space: { hall: "東", block: "ア", number: 1, side: "a" }, reasons: [] }],
        warnings: [],
      },
    });
    expect(readPost).toHaveBeenCalledWith(POST_URL);
    expect(await counts()).toEqual([0, 0, 0, 0]);
  });

  test("本文だけなら、X には聞かない", async () => {
    expect((await (await start({ text: "1日目 東ア-01a" })).json()).parsed.spaces[0].date).toBe("2026-12-30");
    expect(readPost).not.toHaveBeenCalled();
  });

  test("URL と本文があれば、貼った本文を使い、投稿者だけを補う", async () => {
    readPost.mockResolvedValue({ ...POST, text: "途中…", truncated: true });
    const { post } = await (await start({ url: POST_URL, text: "全文 1日目 東ア-01a" })).json();
    expect(post).toEqual({ ...POST, text: "全文 1日目 東ア-01a", truncated: false });
  });

  test.each(["missing", "failed"] as const)("X から読めなければ本文の貼り付けを促し、本文があれば進める: %s", async (result) => {
    readPost.mockResolvedValue(result);
    const res = await start({ url: POST_URL });
    expect(res.status).toBe(422);
    expect((await res.json()).error).toContain("本文をコピーして");
    const { post } = await (await start({ url: POST_URL, text: "2日目 東ア-01a" })).json();
    expect(post).toEqual({ text: "2日目 東ア-01a", authorName: "", xHandle: "shima_ko", truncated: false });
  });

  test("ポストではない URL は断り、読みに行かない", async () => {
    expect((await start({ url: "http://localhost:5432/a/status/1" })).status).toBe(400);
    expect(readPost).not.toHaveBeenCalled();
  });

  test("同じ ID で送り直しても1つだけ作る", async () => {
    const id = crypto.randomUUID();
    const texts = [await start({ id, url: POST_URL }), await start({ id, url: POST_URL })];
    expect(texts.map((res) => res.status)).toEqual([201, 201]);
    expect(await db.$count(agentRuns)).toBe(1);
  });

  test("一覧には確定していないものだけを出し、画像だけのものは出さない", async () => {
    const id = await draft();
    await draft({});
    const done = await draft({ text: "済み" });
    expect((await confirm(done, fresh())).status).toBe(200);
    expect((await get("/imports")).map((row: { id: string }) => row.id)).toEqual([id]);
    expect((await send(owner, "DELETE", `/events/${eventId}/imports/${id}`)).status).toBe(204);
    expect(await get("/imports")).toEqual([]);
  });
});

describe("確定する", () => {
  test("サークル・配置・頒布物・購入をまとめて登録し、頒布物は入力した順に並ぶ", async () => {
    const id = await draft();
    const body = fresh({ items: ["あ", "い", "う", "え"].map((title) => item({ title })) });
    const res = await confirm(id, body);
    expect(res.status).toBe(200);
    const saved = await res.json();
    expect(saved).toMatchObject({ id: body.circle.id, already: false, exhibits: [{ dayId: day2 }] });
    expect(await get(`/circles/${saved.id}`)).toMatchObject({
      name: "しま屋",
      authors: [{ name: "しま子", xHandle: "shima_ko" }],
      exhibits: [{ dayId: day2, spaceRaw: "東ア-01a", space: { hall: "東" } }],
    });
    expect((await get("/purchases")).map((row: { item: { title: string } }) => row.item.title)).toEqual(["あ", "い", "う", "え"]);
  });

  test("続けて2回送られても、1回だけ保存する", async () => {
    const id = await draft();
    const body = fresh({ items: [item()] });
    const results = [await confirm(id, body), await confirm(id, body)];
    expect(await Promise.all(results.map(async (res) => (await res.json()).already))).toEqual([false, true]);
    expect(await counts()).toEqual([1, 1, 1, 1]);
  });

  test("途中で失敗したら、何も保存せず下書きを残す", async () => {
    const id = await draft();
    // 配置の無い日の頒布物。
    expect((await confirm(id, fresh({ items: [item(), item({ dayId: day1 })] }))).status).toBe(400);
    expect(await counts()).toEqual([0, 0, 0, 0]);
    expect(await get("/imports")).toHaveLength(1);
  });

  describe("登録済みのサークル", () => {
    let circleId: string;
    let itemId: string;
    const existing = (changes: object = {}, circle: object = {}) =>
      fresh({ circle: { kind: "existing", id: circleId, version: 1, author: null, ...circle }, ...changes });

    beforeEach(async () => {
      circleId = crypto.randomUUID();
      const circle = {
        id: circleId,
        name: "しま屋",
        authors: [{ name: "しま子", xHandle: "" }],
        exhibits: [{ dayId: day1, spaceRaw: "東ア-01a", visitOrder: 3, memo: "外周" }],
      };
      expect((await send(owner, "POST", `/events/${eventId}/circles`, circle)).status).toBe(201);
      const [{ id: exhibitId }] = (await get(`/circles/${circleId}`)).exhibits;
      const values = { ...item({ price: 500 }), dayId: undefined };
      itemId = values.id;
      expect((await send(owner, "POST", `/events/${eventId}/items`, { ...values, exhibitId })).status).toBe(201);
    });

    test("スペース・別の日・著者・価格・頒布物を足し、巡回順とメモは残す", async () => {
      const body = existing(
        {
          places: [{ dayId: day1, spaceRaw: "東ア-02b" }, { dayId: day2, spaceRaw: "西あ-12b" }],
          prices: [{ itemId, version: 1, price: 800 }],
          items: [item({ title: "グッズ" })],
        },
        { author: { name: "しま子", xHandle: "shima_ko" } },
      );
      expect((await confirm(await draft(), body)).status).toBe(200);
      expect(await get(`/circles/${circleId}`)).toMatchObject({
        name: "しま屋",
        version: 2,
        authors: [{ name: "しま子", xHandle: "" }, { name: "しま子", xHandle: "shima_ko" }],
        exhibits: [
          { dayId: day1, spaceRaw: "東ア-02b", space: { number: 2, side: "b" }, visitOrder: 3, memo: "外周" },
          { dayId: day2, spaceRaw: "西あ-12b" },
        ],
      });
      expect((await get("/purchases")).map((row: { item: object }) => row.item)).toMatchObject([
        { title: "新刊", price: 800, version: 2 },
        { title: "グッズ", price: 1000 },
      ]);
    });

    test("スペースが空なら、いまの番号を残す", async () => {
      expect((await confirm(await draft({}), existing({ places: [{ dayId: day1, spaceRaw: "" }] }))).status).toBe(200);
      expect((await get(`/circles/${circleId}`)).exhibits).toMatchObject([{ spaceRaw: "東ア-01a" }]);
    });

    test.each([
      ["サークル", {}, { version: 9 }],
      ["頒布物", { version: 9 }, {}],
    ])("%sがほかの端末で変わっていたら、何も保存しない", async (_, price, circle) => {
      const body = existing(
        { places: [{ dayId: day1, spaceRaw: "東ア-02b" }], prices: [{ itemId, version: 1, price: 800, ...price }] },
        circle,
      );
      expect((await confirm(await draft(), body)).status).toBe(409);
      expect(await get(`/circles/${circleId}`)).toMatchObject({ version: 1, exhibits: [{ spaceRaw: "東ア-01a" }] });
      expect((await get("/purchases"))[0].item.price).toBe(500);
    });

    test("ほかのイベントのサークルには書けない", async () => {
      const own = eventId;
      const other = await createEvent(owner);
      eventId = other.id;
      const id = await draft();
      const body = existing({ places: [{ dayId: other.dayIds[0], spaceRaw: "東ア-02b" }] });
      expect((await confirm(id, body)).status).toBe(409);
      eventId = own;
      expect(await get(`/circles/${circleId}`)).toMatchObject({ version: 1 });
    });
  });
});

test("ほかの人は、下書きを作れず、読めず、確定も削除もできない", async () => {
  const id = await draft();
  const path = `/events/${eventId}/imports`;
  const results = [
    await start({ text: "あ" }, stranger),
    await send(stranger, "GET", path),
    await send(stranger, "GET", `${path}/${id}`),
    await confirm(id, fresh(), stranger),
    await send(stranger, "DELETE", `${path}/${id}`),
  ];
  expect(results.map((res) => res.status)).toEqual([404, 404, 404, 404, 404]);
  // ほかの人が、自分のイベントから下書きの ID を使っても届かない。
  const other = await createEvent(stranger);
  expect((await send(stranger, "GET", `/events/${other.id}/imports/${id}`)).status).toBe(404);
  expect((await send("", "GET", path)).status).toBe(401);
  expect(await get("/imports")).toHaveLength(1);
});

test("イベントを削除すると、下書きも消える", async () => {
  await draft();
  expect((await send(owner, "DELETE", `/events/${eventId}`)).status).toBe(204);
  expect(await db.$count(agentRuns)).toBe(0);
});
