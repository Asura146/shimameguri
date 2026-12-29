import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";
import { beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { createApp } from "./app";
import { createAuth } from "./auth";
import type { Database } from "./db";
import { groupInvites, groupMembers, groups, users } from "./db/schema";
import { createTestDb } from "./db/test-db";

const ORIGIN = "http://localhost:3001";
const MISSING = "00000000-0000-4000-8000-000000000000";
const DAYS = ["2026-12-30", "2026-12-31"];

type User = { cookie: string; id: string };
type Event = Awaited<ReturnType<typeof createEvent>>;

let db: Database;
let dir: string;
let app: ReturnType<typeof createApp>;
let owner: User;
let friend: User;
let stranger: User;
let mine: Event;
let theirs: Event;
let other: Event;
/** owner が mine を共有して作ったグループ。 */
let group: string;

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
  const days = dates.map((date) => ({ date, budget: 3000 }));
  const values = { name: "冬コミ", venue: "", memo: "秘密のメモ", templateId: template.id, budget: 5000, days };
  expect((await send(user, "POST", "/events", { id, ...values })).status).toBe(201);
  const dayIds: string[] = (await read(user, `/events/${id}`)).days.map((day: { id: string }) => day.id);
  return { id, path: `/events/${id}`, dayIds };
};

const addCircle = async (user: User, event: Event, name: string, changes: { xHandle?: string; days?: number[] } = {}) => {
  const id = crypto.randomUUID();
  const { xHandle = "", days = [0] } = changes;
  const res = await send(user, "POST", `${event.path}/circles`, {
    id,
    name,
    authors: xHandle ? [{ name: "", xHandle }] : [],
    exhibits: days.map((day) => ({ dayId: event.dayIds[day], spaceRaw: "東ア01a", visitOrder: 3, memo: "差し入れ" })),
  });
  expect(res.status).toBe(201);
  const { exhibits } = await read(user, `${event.path}/circles/${id}`);
  return { id, exhibitIds: exhibits.map((exhibit: { id: string }) => exhibit.id) as string[] };
};
const addItem = async (user: User, event: Event, exhibitId: string, title: string) => {
  const body = { id: crypto.randomUUID(), purchaseId: crypto.randomUUID(), exhibitId, title, kind: "new", price: 500, qty: 3, priority: "must" };
  expect((await send(user, "POST", `${event.path}/items`, body)).status).toBe(201);
  return body;
};
const buy = (user: User, event: Event, purchaseId: string) =>
  send(user, "PUT", `${event.path}/purchases/${purchaseId}`, {
    status: "bought",
    paidAmount: 1500,
    recordedAt: "2026-12-30T01:00:00.000Z",
    seen: [],
  });
const addImage = async (user: User, event: Event, kind: string, targetId: string) => {
  const id = crypto.randomUUID();
  const picture = await sharp({ create: { width: 60, height: 30, channels: 3, background: "#c33" } }).jpeg().toBuffer();
  const res = await app.request(`${ORIGIN}/api${event.path}/images/${id}?kind=${kind}&targetId=${targetId}`, {
    method: "PUT",
    headers: { "Content-Type": "application/octet-stream", Origin: ORIGIN, Cookie: user.cookie },
    body: new Uint8Array(picture),
  });
  expect(res.status).toBe(200);
  return id;
};

const createGroup = async (user: User, eventId: string) => {
  const id = crypto.randomUUID();
  expect((await send(user, "POST", "/groups", { id, name: "C109組", eventId })).status).toBe(201);
  return id;
};
const invite = async (): Promise<{ id: string; token: string }> => {
  const { id } = await (await send(owner, "POST", `/groups/${group}/invites`, { days: 7 })).json();
  return (await read(owner, `/groups/${group}/invites`)).find((row: { id: string }) => row.id === id);
};
const accept = (user: User, token: string, eventId: string) => send(user, "POST", "/invites/accept", { token, eventId });
const join = async (user = friend, event = theirs) => {
  expect((await accept(user, (await invite()).token, event.id)).status).toBe(200);
};

beforeAll(async () => {
  vi.stubEnv("BETTER_AUTH_URL", ORIGIN);
  vi.stubEnv("BETTER_AUTH_SECRET", "test-only-3f9c1a7be2d84650b1c7e9a2d5f80364");
  db = await createTestDb();
  dir = await mkdtemp(path.join(tmpdir(), "shimameguri-groups-"));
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
  stranger = await signUp("stranger");
  mine = await createEvent(owner);
  theirs = await createEvent(friend);
  other = await createEvent(stranger);
  group = await createGroup(owner, mine.id);
});

describe("招待と参加", () => {
  test("自分のイベントを選んで参加すると、お互いのイベントを見られる。参加する前は見られない", async () => {
    const { token } = await invite();
    expect(await (await send(friend, "POST", "/invites/preview", { token })).json()).toEqual({
      groupId: group,
      name: "C109組",
      members: ["owner"],
      joined: false,
    });
    expect((await send(friend, "GET", mine.path)).status).toBe(404);
    expect((await send(friend, "GET", `/groups/${group}`)).status).toBe(404);

    expect(await (await accept(friend, token, theirs.id)).json()).toEqual({ id: group });
    expect((await send(friend, "GET", mine.path)).status).toBe(200);
    expect((await send(owner, "GET", theirs.path)).status).toBe(200);
    expect((await read(friend, `/groups/${group}`)).members).toEqual([
      { userId: owner.id, name: "owner", isOwner: true, event: { id: mine.id, name: "冬コミ", dates: DAYS } },
      { userId: friend.id, name: "friend", isOwner: false, event: { id: theirs.id, name: "冬コミ", dates: DAYS } },
    ]);
    expect(await read(friend, "/groups")).toEqual([{ id: group, name: "C109組", eventId: theirs.id, members: 2 }]);
    // 共有されたイベントは、自分のイベント一覧には混ざらない。
    expect((await read(friend, "/events")).map(({ id }: { id: string }) => id)).toEqual([theirs.id]);
  });

  test("ほかの人のイベントは共有できない", async () => {
    expect((await accept(friend, (await invite()).token, other.id)).status).toBe(400);
    expect((await send(friend, "POST", "/groups", { id: crypto.randomUUID(), name: "x", eventId: mine.id })).status).toBe(400);
    await join();
    // 見られるだけのイベントを、別のグループに又貸しすることもできない。
    expect((await send(friend, "PUT", `/groups/${group}/share`, { eventId: mine.id })).status).toBe(400);
    expect((await send(friend, "POST", "/groups", { id: crypto.randomUUID(), name: "x", eventId: mine.id })).status).toBe(400);
  });

  test("期限切れ・取り消し・でたらめのリンクは、同じ応答で断る", async () => {
    const expired = await invite();
    await db.update(groupInvites).set({ expiresAt: new Date(Date.now() - 1000) });
    const revoked = await invite();
    expect((await send(owner, "DELETE", `/groups/${group}/invites/${revoked.id}`)).status).toBe(204);
    const bodies = new Set<string>();
    for (const token of [expired.token, revoked.token, "x".repeat(43)]) {
      for (const res of [await send(friend, "POST", "/invites/preview", { token }), await accept(friend, token, theirs.id)]) {
        expect(res.status).toBe(404);
        bodies.add(await res.text());
      }
    }
    expect(bodies.size).toBe(1);
    expect(await db.$count(groupMembers)).toBe(1);
  });

  test("参加済みの人がもう一度開いても、共有しているイベントは変わらない", async () => {
    await join();
    const another = await createEvent(friend);
    await join(friend, another);
    expect((await read(friend, "/groups"))[0].eventId).toBe(theirs.id);
  });

  test("使えるリンクの数と、参加できる人数には上限がある", async () => {
    const { token } = await invite();
    for (let i = 0; i < 9; i++) await invite();
    expect((await send(owner, "POST", `/groups/${group}/invites`, { days: 1 })).status).toBe(422);
    const extra = Array.from({ length: 29 }, (_, i) => ({ name: `n${i}`, email: `n${i}@example.com` }));
    const added = await db.insert(users).values(extra).returning({ userId: users.id });
    await db.insert(groupMembers).values(added.map(({ userId }) => ({ groupId: group, userId })));
    expect((await accept(friend, token, theirs.id)).status).toBe(422);
  });

  test("作った人だけが、招待・名前の変更・削除・ほかの人を外すことができる", async () => {
    const { id } = await invite();
    await join();
    for (const [method, path, body] of [
      ["PUT", "", { name: "変更" }],
      ["DELETE", "", undefined],
      ["GET", "/invites", undefined],
      ["POST", "/invites", { days: 7 }],
      ["DELETE", `/invites/${id}`, undefined],
      ["DELETE", `/members/${owner.id}`, undefined],
    ] as const) {
      expect([path, (await send(friend, method, `/groups/${group}${path}`, body)).status]).toEqual([path, 403]);
      expect([path, (await send(stranger, method, `/groups/${group}${path}`, body)).status]).toEqual([path, 404]);
    }
    expect((await send(owner, "DELETE", `/groups/${group}/members/${owner.id}`)).status).toBe(400);
    expect((await send(owner, "PUT", `/groups/${group}`, { name: "変更" })).status).toBe(200);
    expect((await read(friend, `/groups/${group}`)).name).toBe("変更");
  });

  test("ログインしていなければ、何も見えない", async () => {
    const anonymous = { cookie: "", id: "" };
    const { token } = await invite();
    expect((await send(anonymous, "POST", "/invites/preview", { token })).status).toBe(401);
    expect((await send(anonymous, "GET", `/groups/${group}`)).status).toBe(401);
  });
});

describe("共有をやめる", () => {
  test.each([
    ["抜ける", () => send(friend, "DELETE", `/groups/${group}/members/${friend.id}`)],
    ["外される", () => send(owner, "DELETE", `/groups/${group}/members/${friend.id}`)],
    ["グループが消える", () => send(owner, "DELETE", `/groups/${group}`)],
  ])("%sと、お互いに見られなくなり、イベントは残る", async (_label, action) => {
    await join();
    expect((await action()).status).toBe(204);
    expect((await send(friend, "GET", mine.path)).status).toBe(404);
    expect((await send(owner, "GET", theirs.path)).status).toBe(404);
    expect((await send(friend, "GET", theirs.path)).status).toBe(200);
    expect((await send(owner, "GET", mine.path)).status).toBe(200);
  });

  test("共有するイベントを替えると、前のものは見られなくなる", async () => {
    await join();
    const another = await createEvent(friend);
    expect((await send(friend, "PUT", `/groups/${group}/share`, { eventId: another.id })).status).toBe(200);
    expect((await send(owner, "GET", theirs.path)).status).toBe(404);
    expect((await send(owner, "GET", another.path)).status).toBe(200);
  });

  test("共有しているイベントを消しても、グループには残り、選び直せる", async () => {
    await join();
    expect((await send(friend, "DELETE", theirs.path)).status).toBe(204);
    expect((await read(owner, `/groups/${group}`)).members[1]).toMatchObject({ name: "friend", event: null });
    expect(await db.$count(groups)).toBe(1);
  });
});

describe("ほかの人のイベント", () => {
  /** イベントの中の、読むだけではない API すべて。後から足した API も、自動で確かめる。 */
  const writes = () => {
    const known = app.routes
      .filter(({ method, path }) => path.startsWith("/api/events/:eventId") && !["GET", "ALL"].includes(method))
      .map(({ method, path }) => `${method} ${path.replace("/api/events/:eventId", "").replace(/:\w+/g, MISSING)}`);
    return [...new Set(known)].map((route) => route.split(" ") as [string, string]);
  };

  test("どの API でも変更できず、グループの外の人にはあることも教えない", async () => {
    await join();
    const { id } = await addCircle(owner, mine, "しま屋");
    for (const path of ["", "/circles", `/circles/${id}`, "/purchases", "/impulses", "/maps"]) {
      expect([path, (await send(friend, "GET", `${mine.path}${path}`)).status]).toEqual([path, 200]);
      expect([path, (await send(stranger, "GET", `${mine.path}${path}`)).status]).toEqual([path, 404]);
    }
    expect(writes().length).toBeGreaterThan(15);
    for (const [method, path] of [...writes(), ["DELETE", `/circles/${id}`]]) {
      const body = method === "DELETE" ? undefined : {};
      expect([method, path, (await send(friend, method, `${mine.path}${path}`, body)).status]).toEqual([method, path, 403]);
      expect([method, path, (await send(stranger, method, `${mine.path}${path}`, body)).status]).toEqual([method, path, 404]);
    }
  });

  test("予算・メモ・巡回順は、持ち主にだけ見える", async () => {
    await join();
    const { id } = await addCircle(owner, mine, "しま屋");
    const seen = async (user: User) => {
      const event = await read(user, mine.path);
      const [listed] = await read(user, `${mine.path}/circles`);
      const [exhibit] = (await read(user, `${mine.path}/circles/${id}`)).exhibits;
      return [event.role, event.budget, event.memo, event.days[0].budget, listed.visitOrder, listed.memo, exhibit.visitOrder, exhibit.memo];
    };
    expect(await seen(owner)).toEqual(["owner", 5000, "秘密のメモ", 3000, 3, "差し入れ", 3, "差し入れ"]);
    expect(await seen(friend)).toEqual(["viewer", null, "", null, null, "", null, ""]);
    const listed = JSON.stringify(await read(friend, `/groups/${group}`));
    expect(listed).not.toMatch(/差し入れ|秘密|visitOrder|@example/);
  });

  test("持ち主の名前と、取り込む先になる自分のイベントが分かる", async () => {
    await join();
    expect((await read(owner, mine.path)).shared).toBeNull();
    expect((await read(friend, mine.path)).shared).toEqual({
      owner: "owner",
      groups: [{ id: group, name: "C109組", myEvent: { id: theirs.id, name: "冬コミ" } }],
    });
  });

  test("全員のリストに、購入状況と支払った金額が出て、画像も見られる", async () => {
    await join();
    const circle = await addCircle(owner, mine, "しま屋");
    const item = await addItem(owner, mine, circle.exhibitIds[0], "新刊");
    await buy(owner, mine, item.purchaseId);
    await addCircle(friend, theirs, "別の店");
    const imageId = await addImage(owner, mine, "menu", circle.exhibitIds[0]);
    const { entries } = await read(friend, `/groups/${group}`);
    expect(entries).toHaveLength(2);
    expect(entries[0]).toMatchObject({
      userId: owner.id,
      eventId: mine.id,
      date: DAYS[0],
      circle: { id: circle.id, name: "しま屋" },
      items: [{ title: "新刊", qty: 3, status: "bought", paidAmount: 1500 }],
    });
    expect((await send(friend, "GET", `${mine.path}/images/${imageId}/full`)).status).toBe(200);
    expect((await send(stranger, "GET", `${mine.path}/images/${imageId}/full`)).status).toBe(404);
  });
});

describe("取り込み", () => {
  const copy = (circleId: string, itemIds: string[], user = friend, to = theirs, from = mine) =>
    send(user, "POST", `${to.path}/copies`, { fromEventId: from.id, circleId, itemIds });

  test("選んだ頒布物と画像を、自分のイベントの同じ日に写す。何度送っても増えない", async () => {
    await join();
    const circle = await addCircle(owner, mine, "しま屋", { days: [0, 1] });
    const wanted = await addItem(owner, mine, circle.exhibitIds[1], "新刊");
    await addItem(owner, mine, circle.exhibitIds[1], "いらない");
    await buy(owner, mine, wanted.purchaseId);
    await addImage(owner, mine, "icon", circle.id);
    await addImage(owner, mine, "menu", circle.exhibitIds[0]);
    await addImage(owner, mine, "item", wanted.id);

    const res = await copy(circle.id, [wanted.id]);
    expect(res.status).toBe(200);
    const { id, ...counts } = await res.json();
    expect(counts).toEqual({ items: 1, skippedDays: 0, skippedImages: 0 });
    const copied = await read(friend, `${theirs.path}/circles/${id}`);
    expect(copied).toMatchObject({ name: "しま屋", iconImageId: expect.any(String) });
    expect(copied.exhibits.map((row: { dayId: string; spaceRaw: string; memo: string; menuImageIds: string[] }) => [row.dayId, row.spaceRaw, row.memo, row.menuImageIds.length])).toEqual([
      [theirs.dayIds[0], "東ア01a", "", 1],
      [theirs.dayIds[1], "東ア01a", "", 0],
    ]);
    const rows = await read(friend, `${theirs.path}/purchases`);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ assigneeId: friend.id, qty: 1, priority: "want", status: "planned", paidAmount: null, item: { title: "新刊", price: 500 } });

    expect(await (await copy(circle.id, [wanted.id])).json()).toEqual({ id, items: 0, skippedDays: 0, skippedImages: 0 });
    expect(await read(friend, `${theirs.path}/circles`)).toHaveLength(2);
    expect(await readdir(path.join(dir, theirs.id))).toHaveLength(6);

    // 元が消えても、写したものは残る。
    await send(owner, "DELETE", mine.path);
    expect((await send(friend, "GET", `${theirs.path}/images/${copied.iconImageId}/thumb`)).status).toBe(200);
  });

  test("X の ID か名前が同じサークルがあれば、そこに足りないものだけを足す", async () => {
    await join();
    const source = await addCircle(owner, mine, "しま屋@新刊あり", { xHandle: "Shima_ya", days: [0, 1] });
    const [first, second] = [await addItem(owner, mine, source.exhibitIds[0], "新刊"), await addItem(owner, mine, source.exhibitIds[1], "既刊")];
    const known = await addCircle(friend, theirs, "しま屋", { xHandle: "shima_ya" });
    await addItem(friend, theirs, known.exhibitIds[0], "新刊");
    expect(await (await copy(source.id, [first.id, second.id])).json()).toMatchObject({ id: known.id, items: 1 });
    const { exhibits, name } = await read(friend, `${theirs.path}/circles/${known.id}`);
    expect(name).toBe("しま屋");
    // 自分のメモは変わらない。
    expect(exhibits.map(({ memo }: { memo: string }) => memo)).toEqual(["差し入れ", ""]);
  });

  test("自分のイベントに無い日の分は写さず、1日も合わなければ断る", async () => {
    const short = await createEvent(friend, [DAYS[1]]);
    const apart = await createEvent(friend, ["2027-08-14"]);
    await join(friend, short);
    const { id } = await addCircle(owner, mine, "しま屋", { days: [0, 1] });
    expect(await (await copy(id, [], friend, short)).json()).toMatchObject({ skippedDays: 1 });
    expect((await copy(id, [], friend, apart)).status).toBe(422);
    expect(await read(friend, `${apart.path}/circles`)).toEqual([]);
  });

  test("見られないイベントからも、ほかの人のイベントへも写せない", async () => {
    const { id } = await addCircle(owner, mine, "しま屋");
    expect((await copy(id, [])).status).toBe(404);
    await join();
    expect((await copy(id, [], owner, theirs)).status).toBe(403);
    expect((await copy(id, [], friend, theirs, theirs)).status).toBe(400);
    // 見られるイベントを通して、別のイベントのサークルや頒布物を写すこともできない。
    const secret = await addCircle(stranger, other, "秘密");
    const secretItem = await addItem(stranger, other, secret.exhibitIds[0], "秘密の本");
    expect((await copy(secret.id, [])).status).toBe(404);
    expect(await (await copy(id, [secretItem.id])).json()).toMatchObject({ items: 0 });
  });
});
