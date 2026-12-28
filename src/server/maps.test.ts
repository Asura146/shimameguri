import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { createApp } from "./app";
import { createAuth } from "./auth";
import { createTestDb } from "./db/test-db";

const ORIGIN = "http://localhost:3001";
const MISSING = "00000000-0000-4000-8000-000000000000";
const AT = { x: 0.25, y: 0.75 };

let dir: string;
let app: ReturnType<typeof createApp>;
let owner: string;
let stranger: string;
let mine: Awaited<ReturnType<typeof createEvent>>;

const send = (cookie: string, method: string, url: string, body?: unknown) =>
  app.request(`${ORIGIN}/api${url}`, {
    method,
    headers: { "Content-Type": "application/json", Origin: ORIGIN, Cookie: cookie },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

const signUp = async (name: string) => {
  const body = { name, email: `${name}@example.com`, password: "correct-horse-battery" };
  const res = await send("", "POST", "/auth/sign-up/email", body);
  return res.headers
    .getSetCookie()
    .map((cookie) => cookie.split(";")[0])
    .join("; ");
};

/** 2日開催のイベントに、両方の日に出るサークルを1つ登録する。 */
const createEvent = async (cookie: string) => {
  const [template] = await (await send(cookie, "GET", "/event-templates")).json();
  const [id, circleId] = [crypto.randomUUID(), crypto.randomUUID()];
  const url = `/events/${id}`;
  const values = { name: "冬コミ", venue: "", memo: "", templateId: template.id, budget: null };
  const dates = ["2026-12-30", "2026-12-31"].map((date) => ({ date, budget: null }));
  await send(cookie, "POST", "/events", { id, ...values, days: dates });
  const { days, version } = await (await send(cookie, "GET", url)).json();
  await send(cookie, "POST", `${url}/circles`, {
    id: circleId,
    name: "しま屋",
    authors: [],
    exhibits: days.map((day: { id: string }) => ({ dayId: day.id, spaceRaw: "", visitOrder: null, memo: "" })),
  });
  const { exhibits } = await (await send(cookie, "GET", `${url}/circles/${circleId}`)).json();
  const [first, second] = exhibits.map((exhibit: { id: string }) => exhibit.id) as string[];
  return { id, url, values, version, days, circleId, first, second };
};
type Created = Awaited<ReturnType<typeof createEvent>>;

const addMap = async (changes: object = {}, cookie = owner, event: Created = mine) => {
  const input = { id: crypto.randomUUID() as string, name: "東ホール", dayId: null, pageCount: 2, ...changes };
  expect((await send(cookie, "POST", `${event.url}/maps`, input)).status).toBe(201);
  return input;
};
const putPage = async (
  targetId: string,
  query = "&pageNo=1",
  { id = crypto.randomUUID() as string, cookie = owner, event = mine }: { id?: string; cookie?: string; event?: Created } = {},
) => {
  const body = await sharp({ create: { width: 80, height: 40, channels: 3, background: "#fff" } }).png().toBuffer();
  const res = await app.request(`${ORIGIN}/api${event.url}/images/${id}?kind=map&targetId=${targetId}${query}`, {
    method: "PUT",
    headers: { "Content-Type": "application/octet-stream", Origin: ORIGIN, Cookie: cookie },
    body: new Uint8Array(body),
  });
  return { id, status: res.status };
};
const addPage = async (mapId: string, pageNo = 1, cookie = owner, event = mine) => {
  const { id, status } = await putPage(mapId, `&pageNo=${pageNo}`, { cookie, event });
  expect(status).toBe(200);
  return id;
};
const pinUrl = (pageId: string, exhibitId: string) => `${mine.url}/pins/${pageId}/${exhibitId}`;
const putPin = async (pageId: string, exhibitId: string, at: unknown = AT, cookie = owner) =>
  (await send(cookie, "PUT", pinUrl(pageId, exhibitId), at)).status;
const list = async () => (await send(owner, "GET", `${mine.url}/maps`)).json();
const pinsOf = async () => (await list())[0].pages[0].pins;
const files = () => readdir(path.join(dir, mine.id)).catch(() => []);

beforeAll(async () => {
  vi.stubEnv("BETTER_AUTH_URL", ORIGIN);
  vi.stubEnv("BETTER_AUTH_SECRET", "test-only-3f9c1a7be2d84650b1c7e9a2d5f80364");
  const db = await createTestDb();
  dir = await mkdtemp(path.join(tmpdir(), "shimameguri-maps-"));
  const auth = createAuth(db);
  app = createApp(
    () => auth,
    () => db,
    () => dir,
  );
  owner = await signUp("owner");
  stranger = await signUp("stranger");
});
afterAll(async () => {
  vi.unstubAllEnvs();
  await rm(dir, { recursive: true, force: true });
});
beforeEach(async () => {
  mine = await createEvent(owner);
});

describe("マップ", () => {
  test("ページを届いた順によらず並べ、画像の大きさも返す", async () => {
    const common = await addMap();
    const second = await addPage(common.id, 2);
    const first = await addPage(common.id, 1);
    const daily = await addMap({ name: "2日目だけ", dayId: mine.days[1].id, pageCount: 1 });
    const page = { width: 80, height: 40, pins: [] };
    expect(await list()).toEqual([
      { ...common, pages: [{ imageId: first, pageNo: 1, ...page }, { imageId: second, pageNo: 2, ...page }] },
      { ...daily, pages: [] },
    ]);
    // ほかの画像を消したときの片付けに、巻き込まれない。
    await send(owner, "DELETE", `${mine.url}/circles/${mine.circleId}`);
    expect((await send(owner, "GET", `${mine.url}/images/${first}/full`)).status).toBe(200);
  });

  test("同じ内容で送り直しても1つだけで、別の内容なら断る", async () => {
    const map = await addMap();
    const page = await addPage(map.id);
    await addMap(map);
    expect((await putPage(map.id, "&pageNo=1", { id: page })).status).toBe(200);
    expect(await list()).toHaveLength(1);
    expect((await send(owner, "POST", `${mine.url}/maps`, { ...map, name: "別" })).status).toBe(409);
    // 登録済みのページは入れ替えられず、送られたファイルも残さない。
    expect((await putPage(map.id)).status).toBe(404);
    expect(await files()).toHaveLength(2);
  });

  test("正しくない内容と、ほかのイベントの開催日は断る", async () => {
    const theirs = await createEvent(stranger);
    for (const change of [{ name: " " }, { pageCount: 0 }, { pageCount: 31 }, { dayId: theirs.days[0].id }, { id: "x" }]) {
      const input = { id: crypto.randomUUID(), name: "東", dayId: null, pageCount: 1, ...change };
      expect((await send(owner, "POST", `${mine.url}/maps`, input)).status).toBe(400);
    }
    const { id } = await addMap();
    for (const query of ["", "&pageNo=0", "&pageNo=x"]) expect((await putPage(id, query)).status).toBe(400);
    expect((await putPage(id, "&pageNo=3")).status).toBe(404);
    expect((await putPage(MISSING)).status).toBe(404);
    expect(await files()).toEqual([]);
  });

  test("名前と開催日を変えても、ページとピンは残る", async () => {
    const { id } = await addMap();
    const page = await addPage(id);
    await putPin(page, mine.first);
    await putPin(page, mine.second);
    const update = async (body: object) => (await send(owner, "PUT", `${mine.url}/maps/${id}`, body)).status;
    // 日の違う配置のピンは出なくなり、全日共通に戻すとまた出る。
    expect(await update({ name: "西ホール", dayId: mine.days[1].id })).toBe(200);
    expect(await list()).toMatchObject([
      { id, name: "西ホール", dayId: mine.days[1].id, pageCount: 2, pages: [{ imageId: page, pins: [{ exhibitId: mine.second }] }] },
    ]);
    expect(await update({ name: "西ホール", dayId: null })).toBe(200);
    expect(await pinsOf()).toHaveLength(2);

    const theirs = await createEvent(stranger);
    for (const body of [{ name: " ", dayId: null }, { name: "東", dayId: theirs.days[0].id }, { name: "東" }]) {
      expect(await update(body)).toBe(400);
    }
    expect((await list())[0]).toMatchObject({ name: "西ホール", dayId: null });
    expect((await send(owner, "PUT", `${mine.url}/maps/${MISSING}`, { name: "東", dayId: null })).status).toBe(404);
  });

  test("消すと、ページの画像とピンも消える", async () => {
    const { id } = await addMap();
    await putPin(await addPage(id), mine.first);
    expect((await send(owner, "DELETE", `${mine.url}/maps/${id}`)).status).toBe(204);
    expect((await send(owner, "DELETE", `${mine.url}/maps/${id}`)).status).toBe(404);
    expect([await list(), await files()]).toEqual([[], []]);
  });

  test("マップがある開催日は外せないが、イベントごとなら消せる", async () => {
    await send(owner, "DELETE", `${mine.url}/circles/${mine.circleId}`);
    const { id } = await addMap({ dayId: mine.days[1].id });
    const without = { ...mine.values, version: mine.version, days: [mine.days[0]].map(({ id, date, budget }) => ({ id, date, budget })) };
    expect((await send(owner, "PUT", mine.url, without)).status).toBe(422);
    await addPage(id);
    expect((await send(owner, "DELETE", mine.url)).status).toBe(204);
  });
});

describe("ピン", () => {
  test("置いて、動かして、外せる", async () => {
    const page = await addPage((await addMap()).id);
    expect(await putPin(page, mine.first)).toBe(200);
    expect(await putPin(page, mine.second, { x: 0, y: 1 })).toBe(200);
    expect(await putPin(page, mine.first, { x: 0.5, y: 0.5 })).toBe(200);
    const moved = [{ exhibitId: mine.first, x: 0.5, y: 0.5 }, { exhibitId: mine.second, x: 0, y: 1 }];
    expect(await pinsOf()).toEqual(expect.arrayContaining(moved));
    expect(await pinsOf()).toHaveLength(2);
    expect((await send(owner, "DELETE", pinUrl(page, mine.first))).status).toBe(204);
    expect((await send(owner, "DELETE", pinUrl(page, mine.first))).status).toBe(404);
    expect(await pinsOf()).toHaveLength(1);
  });

  test("マップの外と、日の違う配置には置けない", async () => {
    const page = await addPage((await addMap({ dayId: mine.days[0].id })).id);
    for (const at of [{ x: 1.01, y: 0 }, { x: 0, y: -0.1 }, { x: null, y: 0 }, {}]) {
      expect(await putPin(page, mine.first, at)).toBe(400);
    }
    expect(await putPin(page, mine.second)).toBe(404);
    expect(await putPin(page, MISSING)).toBe(404);
    expect(await putPin("x", mine.first)).toBe(404);
    expect(await pinsOf()).toEqual([]);
  });

  test("サークルを消すと、ピンも消える", async () => {
    await putPin(await addPage((await addMap()).id), mine.first);
    await send(owner, "DELETE", `${mine.url}/circles/${mine.circleId}`);
    expect(await pinsOf()).toEqual([]);
  });
});

test("ログインしていない人と、メンバーでない人には見せず、触らせない", async () => {
  const map = await addMap();
  const page = await addPage(map.id);
  await putPin(page, mine.first);
  const theirs = await createEvent(stranger);
  for (const [cookie, status] of [["", 401], [stranger, 404]] as const) {
    expect((await send(cookie, "GET", `${mine.url}/maps`)).status).toBe(status);
    expect((await send(cookie, "POST", `${mine.url}/maps`, { ...map, id: crypto.randomUUID() })).status).toBe(status);
    expect((await send(cookie, "PUT", `${mine.url}/maps/${map.id}`, { name: "乗っ取り", dayId: null })).status).toBe(status);
    expect((await send(cookie, "DELETE", `${mine.url}/maps/${map.id}`)).status).toBe(status);
    expect(await putPin(page, mine.first, AT, cookie)).toBe(status);
    expect((await send(cookie, "DELETE", pinUrl(page, mine.first))).status).toBe(status);
    expect((await send(cookie, "GET", `${mine.url}/images/${page}/full`)).status).toBe(status);
  }
  // 自分のイベントの URL に、ほかのイベントの ID を入れても触れない。
  expect((await send(stranger, "PUT", `${theirs.url}/maps/${map.id}`, { name: "乗っ取り", dayId: null })).status).toBe(404);
  expect((await send(stranger, "DELETE", `${theirs.url}/maps/${map.id}`)).status).toBe(404);
  expect((await send(stranger, "DELETE", `${theirs.url}/pins/${page}/${mine.first}`)).status).toBe(404);
  expect((await send(stranger, "PUT", `${theirs.url}/pins/${page}/${theirs.first}`, AT)).status).toBe(404);
  expect((await send(stranger, "POST", `${theirs.url}/maps`, map)).status).toBe(400);
  expect((await putPage(map.id, "&pageNo=2", { cookie: stranger, event: theirs })).status).toBe(404);
  expect((await list())[0].name).toBe("東ホール");
  expect(await pinsOf()).toEqual([{ exhibitId: mine.first, ...AT }]);
});
