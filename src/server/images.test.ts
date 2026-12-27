import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { createApp } from "./app";
import { createAuth } from "./auth";
import type { Database } from "./db";
import { images } from "./db/schema";
import { createTestDb } from "./db/test-db";
import { IMAGE_BYTES_MAX, MENUS_MAX, OWNER_BYTES_MAX } from "./image-rules";

const ORIGIN = "http://localhost:3001";
const MISSING = "00000000-0000-4000-8000-000000000000";

let db: Database;
let dir: string;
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

/** 2日開催のイベントに、両方の日に出るサークル・頒布物・突発購入を1つずつ登録する。 */
const createEvent = async (cookie: string) => {
  const [template] = await (await send(cookie, "GET", "/event-templates")).json();
  const [id, circleId, itemId, impulseId] = Array.from({ length: 4 }, () => crypto.randomUUID());
  const path = `/events/${id}`;
  await send(cookie, "POST", "/events", {
    id,
    name: "冬コミ",
    venue: "",
    memo: "",
    templateId: template.id,
    budget: null,
    days: ["2026-12-30", "2026-12-31"].map((date) => ({ date, budget: null })),
  });
  const { days } = await (await send(cookie, "GET", path)).json();
  await send(cookie, "POST", `${path}/circles`, {
    id: circleId,
    name: "しま屋",
    authors: [],
    exhibits: days.map((day: { id: string }) => ({ dayId: day.id, spaceRaw: "", visitOrder: null, memo: "" })),
  });
  const { exhibits } = await (await send(cookie, "GET", `${path}/circles/${circleId}`)).json();
  const [first, second] = exhibits.map((exhibit: { id: string }) => exhibit.id) as string[];
  await send(cookie, "POST", `${path}/items`, {
    id: itemId,
    purchaseId: crypto.randomUUID(),
    exhibitId: second,
    title: "新刊",
    kind: "new",
    price: 500,
    qty: 1,
    priority: "want",
  });
  const impulse = { id: impulseId, place: "東ア-01a", amount: 500, dayId: null, recordedAt: "2026-12-30T01:00:00.000Z" };
  expect((await send(cookie, "POST", `${path}/impulses`, impulse)).status).toBe(201);
  return { id, path, circleId, itemId, impulseId, first, second };
};

const picture = (width = 60, height = 30) =>
  sharp({ create: { width, height, channels: 3, background: "#c33" } });
const put = (
  kind: string,
  targetId: string,
  { id = crypto.randomUUID() as string, body, cookie = owner, path = mine.path }: { id?: string; body?: Buffer; cookie?: string; path?: string } = {},
) =>
  (async () =>
    app.request(`${ORIGIN}/api${path}/images/${id}?kind=${kind}&targetId=${targetId}`, {
      method: "PUT",
      headers: { "Content-Type": "application/octet-stream", Origin: ORIGIN, Cookie: cookie },
      body: new Uint8Array(body ?? (await picture().jpeg().toBuffer())),
    }))();
const add = async (kind: string, targetId: string, body?: Buffer) => {
  const id = crypto.randomUUID();
  expect((await put(kind, targetId, { id, body })).status).toBe(200);
  return id;
};
const get = (id: string, size = "full", cookie = owner, path = mine.path) =>
  send(cookie, "GET", `${path}/images/${id}/${size}`);
const read = async (id: string, size?: string) => Buffer.from(await (await get(id, size)).arrayBuffer());
const files = () => readdir(path.join(dir, mine.id)).catch(() => []);
const circle = async () => (await send(owner, "GET", `${mine.path}/circles/${mine.circleId}`)).json();

beforeAll(async () => {
  vi.stubEnv("BETTER_AUTH_URL", ORIGIN);
  vi.stubEnv("BETTER_AUTH_SECRET", "test-only-3f9c1a7be2d84650b1c7e9a2d5f80364");
  db = await createTestDb();
  dir = await mkdtemp(path.join(tmpdir(), "shimameguri-images-"));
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

describe("登録", () => {
  test("アイコン・お品書き・頒布物・突発購入に付き、それぞれの API から分かる", async () => {
    const icon = await add("icon", mine.circleId);
    const menus = [await add("menu", mine.first), await add("menu", mine.first)];
    const item = await add("item", mine.itemId);
    const impulse = await add("impulse", mine.impulseId);

    expect(await circle()).toMatchObject({
      iconImageId: icon,
      exhibits: [{ menuImageIds: menus }, { menuImageIds: [] }],
    });
    const listed = await (await send(owner, "GET", `${mine.path}/circles`)).json();
    expect(listed).toMatchObject([
      { circle: { iconImageId: icon }, menuImageIds: menus },
      { circle: { iconImageId: icon }, menuImageIds: [] },
    ]);
    expect(await (await send(owner, "GET", `${mine.path}/purchases`)).json()).toMatchObject([{ item: { imageId: item } }]);
    expect(await (await send(owner, "GET", `${mine.path}/impulses`)).json()).toMatchObject([{ imageId: impulse }]);
  });

  test("撮影位置などの EXIF を消し、向きは画像に反映する", async () => {
    const body = await picture()
      .withExif({ IFD0: { Copyright: "SECRET" }, IFD3: { GPSLatitudeRef: "N", GPSLatitude: "35/1 37/1 0/1" } })
      .withMetadata({ orientation: 6 })
      .jpeg()
      .toBuffer();
    expect((await sharp(body).metadata()).exif).toBeDefined();
    const id = await add("menu", mine.first, body);
    for (const size of ["full", "thumb"]) {
      const { exif, orientation, width, height } = await sharp(await read(id, size)).metadata();
      expect({ exif, orientation, width, height }).toEqual({ exif: undefined, orientation: undefined, width: 30, height: 60 });
    }
  });

  test("お品書きは原寸で残し、ほかの画像とサムネイルは小さくする", async () => {
    const body = await picture(3000, 1500).png().toBuffer();
    const width = async (id: string, size?: string) => (await sharp(await read(id, size)).metadata()).width;
    const menu = await add("menu", mine.first, body);
    expect([await width(menu), await width(menu, "thumb")]).toEqual([3000, 400]);
    expect(await width(await add("item", mine.itemId, body))).toBe(2048);
    expect(await width(await add("icon", mine.circleId, body))).toBe(512);
  });

  test("同じ ID で送り直しても1枚だけで、入れ替えると前の画像は消える", async () => {
    const id = await add("menu", mine.first);
    expect((await put("menu", mine.first, { id })).status).toBe(200);
    expect((await circle()).exhibits[0].menuImageIds).toEqual([id]);

    const before = await add("icon", mine.circleId);
    const after = await add("icon", mine.circleId);
    expect((await circle()).iconImageId).toBe(after);
    expect((await get(before)).status).toBe(404);
    expect((await files()).toSorted()).toEqual([id, after].flatMap((name) => [`${name}.full`, `${name}.thumb`]).toSorted());
  });

  test("同時に同じ ID が届いても、画像は残る", async () => {
    const id = crypto.randomUUID();
    const results = await Promise.all([put("item", mine.itemId, { id }), put("item", mine.itemId, { id })]);
    expect(results.map(({ status }) => status)).toEqual([200, 200]);
    expect((await get(id)).status).toBe(200);
  });

  test("サークルや頒布物を編集しても、画像は残る", async () => {
    const icon = await add("icon", mine.circleId);
    const menu = await add("menu", mine.first);
    const { version, authors, exhibits } = await circle();
    const rows = exhibits.map(({ id, dayId, spaceRaw, visitOrder, memo }: Record<string, unknown>) => ({ id, dayId, spaceRaw, visitOrder, memo }));
    const body = { name: "改名", authors, version, exhibits: rows };
    expect((await send(owner, "PUT", `${mine.path}/circles/${mine.circleId}`, body)).status).toBe(200);
    expect(await circle()).toMatchObject({ name: "改名", iconImageId: icon, exhibits: [{ menuImageIds: [menu] }, {}] });
    // お品書きのある配置は、頒布物のある配置と同じく外せない。
    const without = { ...body, version: version + 1, exhibits: rows.slice(1) };
    expect((await send(owner, "PUT", `${mine.path}/circles/${mine.circleId}`, without)).status).toBe(422);
  });
});

describe("断るもの", () => {
  test.each([
    ["画像でない", Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'><script>alert(1)</script></svg>")],
    ["空", Buffer.alloc(0)],
  ])("%sファイル", async (_label, body) => {
    expect((await put("menu", mine.first, { body })).status).toBe(400);
    expect(await files()).toEqual([]);
  });

  test("使えない形式と、途中で切れた画像", async () => {
    expect((await put("menu", mine.first, { body: await picture().gif().toBuffer() })).status).toBe(400);
    const whole = await sharp({ create: { width: 500, height: 500, channels: 3, background: "#c33", noise: { type: "gaussian", mean: 128, sigma: 30 } } })
      .jpeg()
      .toBuffer();
    expect((await put("menu", mine.first, { body: whole.subarray(0, whole.length / 2) })).status).toBe(400);
  });

  test("大きすぎるファイル", async () => {
    expect((await put("menu", mine.first, { body: Buffer.alloc(IMAGE_BYTES_MAX + 1) })).status).toBe(413);
  });

  test("付ける先が無いか、ほかのイベントのもの。ファイルも残さない", async () => {
    const theirs = await createEvent(stranger);
    for (const [kind, targetId] of [
      ["icon", theirs.circleId],
      ["menu", theirs.first],
      ["item", theirs.itemId],
      ["impulse", theirs.impulseId],
      ["menu", MISSING],
    ]) {
      expect((await put(kind, targetId)).status).toBe(404);
    }
    expect(await files()).toEqual([]);
    expect((await put("other", mine.first)).status).toBe(400);
  });

  test("お品書きの枚数と、持ち主が使える量の上限", async () => {
    for (let i = 0; i < MENUS_MAX; i++) await add("menu", mine.first);
    expect((await put("menu", mine.first)).status).toBe(400);

    const other = await createEvent(owner);
    await db.insert(images).values([1, 2].map(() => ({ id: crypto.randomUUID(), eventId: other.id, type: "image/png" as const, bytes: OWNER_BYTES_MAX / 2 })));
    expect((await put("item", mine.itemId)).status).toBe(413);
    await send(owner, "DELETE", other.path);
    expect((await put("item", mine.itemId)).status).toBe(200);
  });

  test("保存先を決めていなければ、画像だけが使えない", async () => {
    const auth = createAuth(db);
    const saved = app;
    app = createApp(
      () => auth,
      () => db,
      () => undefined,
    );
    const status = (await put("item", mine.itemId)).status;
    const event = (await send(owner, "GET", mine.path)).status;
    app = saved;
    expect([status, event]).toEqual([503, 200]);
  });
});

describe("配信", () => {
  test("途中のキャッシュに残さず、種類を決めて返す", async () => {
    const id = await add("menu", mine.first);
    const res = await get(id);
    expect(res.headers.get("Cache-Control")).toBe("private, no-store");
    expect(res.headers.get("Content-Type")).toBe("image/jpeg");
    expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect((await get(id, "thumb")).headers.get("Content-Type")).toBe("image/webp");
  });

  test("ログインしていない人と、メンバーでない人には見せず、触らせない", async () => {
    const theirs = await createEvent(stranger);
    const id = await add("menu", mine.first);
    for (const size of ["full", "thumb"]) {
      expect((await get(id, size, "")).status).toBe(401);
      expect((await get(id, size, stranger)).status).toBe(404);
      // 自分のイベントの URL に、ほかのイベントの画像の ID を入れても見えない。
      expect((await get(id, size, stranger, theirs.path)).status).toBe(404);
    }
    expect((await put("menu", mine.first, { cookie: "" })).status).toBe(401);
    expect((await put("menu", mine.first, { cookie: stranger })).status).toBe(404);
    expect((await send(stranger, "DELETE", `${theirs.path}/images/${id}`)).status).toBe(404);
    // ほかのイベントの ID を使って送っても、元の画像は変わらない。
    expect((await put("menu", theirs.first, { id, cookie: stranger, path: theirs.path })).status).toBe(400);
    expect((await get(id)).status).toBe(200);
  });

  test("無い画像と、正しくない指定", async () => {
    const id = await add("menu", mine.first);
    for (const [image, size] of [[MISSING, "full"], ["x", "full"], [id, "other"], ["..%2F..%2Fx", "full"]]) {
      expect((await get(image, size)).status).toBe(404);
    }
  });
});

describe("削除", () => {
  test("画像だけを消すと、付けた先からも外れる", async () => {
    const icon = await add("icon", mine.circleId);
    const menu = await add("menu", mine.first);
    for (const id of [icon, menu]) {
      expect((await send(owner, "DELETE", `${mine.path}/images/${id}`)).status).toBe(204);
      expect((await send(owner, "DELETE", `${mine.path}/images/${id}`)).status).toBe(404);
    }
    expect(await circle()).toMatchObject({ iconImageId: null, exhibits: [{ menuImageIds: [] }, {}] });
    expect(await files()).toEqual([]);
  });

  test("付けた先を消すと画像も消え、ほかの画像は残る", async () => {
    await add("icon", mine.circleId);
    await add("menu", mine.first);
    const item = await add("item", mine.itemId);
    const impulse = await add("impulse", mine.impulseId);
    await send(owner, "DELETE", `${mine.path}/items/${mine.itemId}`);
    expect((await get(item)).status).toBe(404);
    await send(owner, "DELETE", `${mine.path}/circles/${mine.circleId}`);
    expect((await files()).toSorted()).toEqual([`${impulse}.full`, `${impulse}.thumb`]);
    await send(owner, "DELETE", `${mine.path}/impulses/${mine.impulseId}`);
    expect(await files()).toEqual([]);
  });

  test("イベントを消すと、フォルダごと消える", async () => {
    await add("menu", mine.first);
    expect((await send(owner, "DELETE", mine.path)).status).toBe(204);
    expect(await readdir(dir)).not.toContain(mine.id);
  });
});
