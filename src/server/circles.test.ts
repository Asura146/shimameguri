import { beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { createApp } from "./app";
import { createAuth } from "./auth";
import type { Database } from "./db";
import { circleAuthors, circles, exhibits, users } from "./db/schema";
import { createTestDb } from "./db/test-db";

const ORIGIN = "http://localhost:3001";
const MISSING = "00000000-0000-4000-8000-000000000000";

let db: Database;
let app: ReturnType<typeof createApp>;
let owner: string;
let stranger: string;
let comiket: string;
let generic: string;
let eventId: string;
let day1: string;
let day2: string;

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

const eventValues = () => ({ name: "冬コミ", venue: "", memo: "", templateId: comiket, budget: null });

const createEvent = async (cookie: string) => {
  const id = crypto.randomUUID();
  const days = ["2026-12-30", "2026-12-31"].map((date) => ({ date, budget: null }));
  expect((await send(cookie, "POST", "/events", { ...eventValues(), id, days })).status).toBe(201);
  const event = await (await send(cookie, "GET", `/events/${id}`)).json();
  return { id, dayIds: event.days.map((day: { id: string }) => day.id) as string[] };
};

const place = (dayId: string, spaceRaw = "東ア-01a", changes: object = {}) => ({
  dayId,
  spaceRaw,
  visitOrder: null,
  memo: "",
  ...changes,
});
const values = (changes: object = {}) => ({
  name: "しま屋",
  authors: [{ name: "しま子", xHandle: "shima_ko" }],
  exhibits: [place(day1)],
  ...changes,
});
const input = (changes: object = {}) => ({ id: crypto.randomUUID(), ...values(changes) });

const create = async (changes: object = {}): Promise<string> => {
  const res = await send(owner, "POST", `/events/${eventId}/circles`, input(changes));
  expect(res.status).toBe(201);
  return (await res.json()).id;
};
const put = (id: string, changes: object = {}) =>
  send(owner, "PUT", `/events/${eventId}/circles/${id}`, values({ version: 1, ...changes }));
const read = async (id: string) => (await send(owner, "GET", `/events/${eventId}/circles/${id}`)).json();
const list = async () => (await send(owner, "GET", `/events/${eventId}/circles`)).json();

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
  const templates = await (await send(owner, "GET", "/event-templates")).json();
  [comiket, generic] = templates.map((template: { id: string }) => template.id);
  const event = await createEvent(owner);
  eventId = event.id;
  [day1, day2] = event.dayIds;
});

describe("登録と表示", () => {
  test("「東ア-01a」を分けて保存し、日ごとに別の配置を持てる", async () => {
    const id = await create({
      exhibits: [place(day2, "西1 な-06b", { visitOrder: 3, memo: "外周" }), place(day1)],
    });
    expect(await read(id)).toEqual({
      iconImageId: null,
      id,
      name: "しま屋",
      authors: [{ name: "しま子", xHandle: "shima_ko" }],
      version: 1,
      exhibits: [
        {
          id: expect.any(String),
          dayId: day1,
          spaceRaw: "東ア-01a",
          space: { hall: "東", block: "ア", number: 1, side: "a" },
          visitOrder: null,
          menuImageIds: [],
          memo: "",
        },
        {
          id: expect.any(String),
          dayId: day2,
          spaceRaw: "西1 な-06b",
          space: { hall: "西1", block: "な", number: 6, side: "b" },
          visitOrder: 3,
          menuImageIds: [],
          memo: "外周",
        },
      ],
    });
  });

  test("著者を2人以上、入力した順に持てる。名前か X の ID だけでもよく、いなくてもよい", async () => {
    const authors = [
      { name: "めぐり", xHandle: "" },
      { name: "しま子", xHandle: "shima_ko" },
      { name: "", xHandle: "third_1" },
    ];
    const id = await create({ authors });
    expect((await read(id)).authors).toEqual(authors);
    expect((await list())[0].circle).toEqual({ id, name: "しま屋", iconImageId: null, version: 1, authors });

    expect((await put(id, { authors: [authors[2], authors[0]] })).status).toBe(200);
    expect((await read(id)).authors).toEqual([authors[2], authors[0]]);
    expect((await put(id, { version: 2, authors: [] })).status).toBe(200);
    expect((await read(id)).authors).toEqual([]);
  });

  test("書式に合わない番号も、書いたまま残す", async () => {
    const id = await create({ exhibits: [place(day1, "企業 1234")] });
    expect((await read(id)).exhibits[0]).toMatchObject({ spaceRaw: "企業 1234", space: null });
  });

  test("一覧は、開催日・ホール・ブロック・番号の順に並ぶ", async () => {
    await create({ exhibits: [place(day2, "東ア-01a")] });
    for (const space of ["", "南a-01a", "未定", "西あ-01a", "東イ-01a", "東ア-10a", "東ア-02b"]) {
      await create({ exhibits: [place(day1, space)] });
    }
    expect((await list()).map((row: { spaceRaw: string }) => row.spaceRaw)).toEqual([
      "東ア-02b", "東ア-10a", "東イ-01a", "西あ-01a", "南a-01a", "未定", "", "東ア-01a",
    ]);
  });

  test.each<[string, () => object]>([
    ["空白だけの名前", () => ({ name: " " })],
    ["X の ID にできない文字", () => ({ authors: [{ name: "しま子", xHandle: "@shima" }] })],
    ["名前も X の ID も無い著者", () => ({ authors: [{ name: " ", xHandle: "" }] })],
    ["11人の著者", () => ({ authors: Array.from({ length: 11 }, () => ({ name: "著者", xHandle: "" })) })],
    ["配置なし", () => ({ exhibits: [] })],
    ["同じ日の配置が2つ", () => ({ exhibits: [place(day1), place(day1, "東イ-01a")] })],
    ["無い開催日", () => ({ exhibits: [place(MISSING)] })],
    ["0番目の巡回順", () => ({ exhibits: [place(day1, "", { visitOrder: 0 })] })],
    ["長すぎるスペース番号", () => ({ exhibits: [place(day1, "あ".repeat(51))] })],
  ])("%sは受け付けない", async (_label, changes) => {
    expect((await send(owner, "POST", `/events/${eventId}/circles`, input(changes()))).status).toBe(400);
    expect(await db.$count(circles)).toBe(0);
    const id = await create();
    const before = await read(id);
    expect((await put(id, changes())).status).toBe(400);
    expect(await read(id)).toEqual(before);
  });
});

describe("登録のやり直し", () => {
  test("同じ ID と内容なら1件だけ作り、内容が違えば 409 にして前のまま残す", async () => {
    const body = input({ exhibits: [place(day1), place(day2)] });
    const again = { ...body, exhibits: body.exhibits.toReversed() };
    const results = await Promise.all([body, again].map((json) => send(owner, "POST", `/events/${eventId}/circles`, json)));
    expect(results.map((res) => res.status)).toEqual([201, 201]);
    expect([await db.$count(circles), await db.$count(exhibits)]).toEqual([1, 2]);

    const before = await read(body.id);
    const changed = { ...body, exhibits: [place(day1, "東イ-02b"), place(day2)] };
    expect((await send(owner, "POST", `/events/${eventId}/circles`, changed)).status).toBe(409);
    const joint = { ...body, authors: [...body.authors, { name: "めぐり", xHandle: "" }] };
    expect((await send(owner, "POST", `/events/${eventId}/circles`, joint)).status).toBe(409);
    expect(await read(body.id)).toEqual(before);
  });
});

describe("編集と削除", () => {
  test("残した配置の ID は変わらず、番号は分け直す", async () => {
    const id = await create();
    const [first] = (await read(id)).exhibits;
    const res = await put(id, {
      name: "しま屋本舗",
      exhibits: [{ ...place(day2, "西あ-12b"), id: first.id }, place(day1, "")],
    });
    expect(res.status).toBe(200);
    expect(await read(id)).toMatchObject({
      name: "しま屋本舗",
      version: 2,
      exhibits: [
        { dayId: day1, spaceRaw: "", space: null },
        { id: first.id, dayId: day2, space: { hall: "西", block: "あ", number: 12, side: "b" } },
      ],
    });
  });

  test("古い画面からの保存と、ほかのサークルの配置の書き換えは 409 になり、何も変わらない", async () => {
    const id = await create();
    const other = await create({ name: "別のサークル" });
    const [otherPlace] = (await read(other)).exhibits;
    expect((await put(id, { exhibits: [{ ...place(day1, "西あ-01a"), id: otherPlace.id }] })).status).toBe(409);
    expect((await put(id, { name: "先に保存", exhibits: [place(day1)] })).status).toBe(200);
    const saved = await read(id);
    expect((await put(id, { name: "古い画面" })).status).toBe(409);
    expect(await read(id)).toEqual(saved);
    expect((await read(other)).exhibits).toEqual([otherPlace]);
  });

  test("サークルを消すと配置も消え、ほかは残る", async () => {
    const id = await create();
    const other = await create();
    expect((await send(owner, "DELETE", `/events/${eventId}/circles/${id}`)).status).toBe(204);
    expect((await send(owner, "DELETE", `/events/${eventId}/circles/${id}`)).status).toBe(404);
    expect((await list()).map((row: { circle: { id: string } }) => row.circle.id)).toEqual([other]);
    expect(await db.$count(circles)).toBe(1);
  });
});

describe("イベントを変えたとき", () => {
  const editEvent = (dayIds: string[], changes: object = {}) =>
    send(owner, "PUT", `/events/${eventId}`, {
      ...eventValues(),
      version: 1,
      days: dayIds.map((id) => ({ id, date: id === day1 ? "2026-12-30" : "2026-12-31", budget: null })),
      ...changes,
    });

  test("サークルのある開催日は外せず、イベントも変わらない。無い日は外せる", async () => {
    await create();
    expect((await editEvent([day2], { name: "変更" })).status).toBe(422);
    expect(await (await send(owner, "GET", `/events/${eventId}`)).json()).toMatchObject({ name: "冬コミ", version: 1 });
    expect(await list()).toHaveLength(1);
    expect((await editEvent([day1])).status).toBe(200);
  });

  test("テンプレートを替えると、スペース番号を分け直す", async () => {
    const id = await create();
    expect((await editEvent([day1, day2], { templateId: generic })).status).toBe(200);
    expect((await read(id)).exhibits[0]).toMatchObject({ spaceRaw: "東ア-01a", space: null });
    expect((await editEvent([day1, day2], { version: 2 })).status).toBe(200);
    expect((await read(id)).exhibits[0].space).toMatchObject({ hall: "東", block: "ア" });
  });

  test("イベントを消すと、サークルも残らない", async () => {
    await create({ exhibits: [place(day1), place(day2)] });
    expect((await send(owner, "DELETE", `/events/${eventId}`)).status).toBe(204);
    expect([await db.$count(circles), await db.$count(circleAuthors), await db.$count(exhibits)]).toEqual([0, 0, 0]);
  });
});

describe("ほかのイベントのサークル", () => {
  test("メンバーでなければ、イベントごと見つからない", async () => {
    const id = await create();
    for (const [method, path] of [["GET", ""], ["POST", ""], ["GET", `/${id}`], ["PUT", `/${id}`], ["DELETE", `/${id}`]]) {
      const body = method === "GET" || method === "DELETE" ? undefined : input();
      const res = await send(stranger, method, `/events/${eventId}/circles${path}`, body);
      expect(res.status).toBe(404);
      expect(await res.json()).toEqual({ error: "イベントが見つかりません" });
    }
    expect(await list()).toHaveLength(1);
  });

  test("自分のイベントを通しても、ほかの人のサークルや開催日には触れない", async () => {
    const id = await create();
    const before = await read(id);
    const mine = await createEvent(stranger);
    const path = `/events/${mine.id}/circles`;
    const body = values({ exhibits: [place(mine.dayIds[0])] });
    expect((await send(stranger, "GET", `${path}/${id}`)).status).toBe(404);
    expect((await send(stranger, "PUT", `${path}/${id}`, { ...body, version: 1 })).status).toBe(404);
    expect((await send(stranger, "DELETE", `${path}/${id}`)).status).toBe(404);
    expect((await send(stranger, "POST", path, { ...body, id })).status).toBe(400);
    expect((await send(stranger, "POST", path, input())).status).toBe(400);
    expect(await (await send(stranger, "GET", path)).json()).toEqual([]);
    expect(await read(id)).toEqual(before);
  });
});
