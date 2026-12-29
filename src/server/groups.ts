import { randomBytes } from "node:crypto";
import { and, asc, count, eq, gt, inArray, lte } from "drizzle-orm";
import { Hono } from "hono";
import { createMiddleware } from "hono/factory";
import * as z from "zod";
import type { UserEnv } from "./auth";
import { withSpace } from "./circles";
import type { Database } from "./db";
import {
  circles,
  eventDays,
  events,
  eventTemplates,
  exhibits,
  groupInvites,
  groupMembers,
  groups,
  items,
  purchases,
  users,
} from "./db/schema";
import { cancelPending } from "./errand-changes";
import { GROUP_MEMBERS_MAX, GROUP_NAME_MAX, INVITE_DAYS, INVITES_MAX } from "./group-rules";
import { INVALID, validJson } from "./valid-json";

const DAY = 24 * 60 * 60 * 1000;

const name = z.string().trim().min(1).max(GROUP_NAME_MAX);
/** eventId は、グループに共有する自分のイベント。 */
const createInput = z.object({ id: z.uuid(), name, eventId: z.uuid() });
const shareInput = z.object({ eventId: z.uuid() });
/** 何日間使えるか。 */
const inviteInput = z.object({ days: z.union(INVITE_DAYS.map((days) => z.literal(days))) });
const token = z.string().min(1).max(100);

const NOT_FOUND = { error: "グループが見つかりません" };
const MEMBER_NOT_FOUND = { error: "メンバーが見つかりません" };
const OWNER_ONLY = { error: "グループを作った人だけができます" };
/** 期限切れ・取り消し・もともと無いものを、見分けられないようにする。 */
const INVITE_NOT_FOUND = { error: "この招待リンクは使えません。期限が切れたか、取り消されています" };

/** グループのメンバーだと確かめたあとの API で使える値。 */
type GroupEnv = { Variables: UserEnv["Variables"] & { isOwner: boolean } };

/** 自分のイベントか確かめ、保存が終わるまで消されないようにする。ほかの人のものは共有できない。 */
async function lockMyEvent(tx: Database, eventId: string, userId: string) {
  const rows = await tx
    .select({ id: events.id })
    .from(events)
    .where(and(eq(events.id, eventId), eq(events.ownerId, userId)))
    .for("key share");
  return rows.length > 0;
}

/** 共有されたイベントのサークルと頒布物。巡回順とメモは、持ち主だけのものなので入れない。 */
async function readEntries(db: Database, shared: { userId: string; eventId: string }[]) {
  const eventIds = [...new Set(shared.map(({ eventId }) => eventId))];
  const rows = await db
    .select({
      exhibitId: exhibits.id,
      eventId: exhibits.eventId,
      date: eventDays.date,
      spaceRaw: exhibits.spaceRaw,
      hall: exhibits.hall,
      block: exhibits.block,
      number: exhibits.number,
      side: exhibits.side,
      circle: { id: circles.id, name: circles.name, iconImageId: circles.iconImageId },
    })
    .from(exhibits)
    .innerJoin(circles, eq(circles.id, exhibits.circleId))
    .innerJoin(eventDays, eq(eventDays.id, exhibits.dayId))
    .where(inArray(exhibits.eventId, eventIds));
  const wanted = await db
    .select({
      id: purchases.id,
      exhibitId: items.exhibitId,
      title: items.title,
      kind: items.kind,
      price: items.price,
      qty: purchases.qty,
      priority: purchases.priority,
      status: purchases.status,
      paidAmount: purchases.paidAmount,
    })
    .from(purchases)
    .innerJoin(items, eq(items.id, purchases.itemId))
    .innerJoin(exhibits, eq(exhibits.id, items.exhibitId))
    .where(inArray(exhibits.eventId, eventIds))
    .orderBy(asc(items.createdAt), asc(items.id));
  const byExhibit = Map.groupBy(wanted, ({ exhibitId }) => exhibitId);
  return shared.flatMap(({ userId, eventId }) =>
    rows
      .filter((row) => row.eventId === eventId)
      .map((row) => ({
        ...withSpace(row),
        userId,
        items: byExhibit.get(row.exhibitId) ?? [],
      })),
  );
}

/** グループ。それぞれが自分のイベントを1つ選んで共有し、ほかの人のものは見るだけにする。 */
export function groupRoutes(getDb: () => Database) {
  const isMember = (groupId: string, userId: string) =>
    and(eq(groupMembers.groupId, groupId), eq(groupMembers.userId, userId));

  /** メンバーだけを通す。`/:groupId` 以下の API には必ずこれを付ける。ほかの人には、あることも教えない。 */
  const requireMember = createMiddleware<GroupEnv>(async (c, next) => {
    const groupId = z.uuid().safeParse(c.req.param("groupId"));
    const userId = c.get("user").id;
    const [group] = groupId.success
      ? await getDb()
          .select({ ownerId: groups.ownerId })
          .from(groups)
          .innerJoin(groupMembers, eq(groupMembers.groupId, groups.id))
          .where(isMember(groupId.data, userId))
      : [];
    if (!group) return c.json(NOT_FOUND, 404);
    c.set("isOwner", group.ownerId === userId);
    await next();
  });
  const requireOwner = createMiddleware<GroupEnv>(async (c, next) => {
    if (!c.get("isOwner")) return c.json(OWNER_ONLY, 403);
    await next();
  });

  return (
    new Hono<GroupEnv>()
      .use("/:groupId", requireMember)
      .use("/:groupId/*", requireMember)
      /** 入っているグループ。新しいものから並べる。 */
      .get("/", async (c) => {
        const db = getDb();
        const rows = await db
          .select({ id: groups.id, name: groups.name, eventId: groupMembers.eventId })
          .from(groups)
          .innerJoin(groupMembers, eq(groupMembers.groupId, groups.id))
          .where(eq(groupMembers.userId, c.get("user").id));
        const sizes = await db
          .select({ id: groups.id, createdAt: groups.createdAt, members: count() })
          .from(groups)
          .innerJoin(groupMembers, eq(groupMembers.groupId, groups.id))
          .where(
            inArray(
              groups.id,
              rows.map(({ id }) => id),
            ),
          )
          .groupBy(groups.id);
        return c.json(
          sizes
            .toSorted((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
            .flatMap(({ id, members }) => {
              const row = rows.find((group) => group.id === id);
              return row ? [{ ...row, members }] : [];
            }),
        );
      })
      .post("/", validJson(createInput), async (c) => {
        const userId = c.get("user").id;
        const { id, name, eventId } = c.req.valid("json");
        const saved = await getDb().transaction(async (tx) => {
          if (!(await lockMyEvent(tx, eventId, userId))) return false;
          const created = await tx
            .insert(groups)
            .values({ id, name, ownerId: userId })
            .onConflictDoNothing({ target: groups.id })
            .returning({ id: groups.id });
          // 応答が届かずに送り直したものなら、前に作ったものを返す。
          if (created.length === 0) return (await tx.$count(groups, and(eq(groups.id, id), eq(groups.ownerId, userId)))) > 0;
          await tx.insert(groupMembers).values({ groupId: id, userId, eventId });
          return true;
        });
        return saved ? c.json({ id }, 201) : c.json(INVALID, 400);
      })
      /** メンバーと、全員のリスト。メールアドレスは、ほかの人に見せない。 */
      .get("/:groupId", async (c) => {
        const db = getDb();
        const groupId = c.req.param("groupId");
        const userId = c.get("user").id;
        const [group] = await db
          .select({ id: groups.id, name: groups.name, ownerId: groups.ownerId })
          .from(groups)
          .where(eq(groups.id, groupId));
        // 確かめた直後に消されたとき。
        if (!group) return c.json(NOT_FOUND, 404);
        const rows = await db
          .select({
            userId: users.id,
            name: users.name,
            eventId: events.id,
            eventName: events.name,
            hallLabels: eventTemplates.hallLabels,
          })
          .from(groupMembers)
          .innerJoin(users, eq(users.id, groupMembers.userId))
          .leftJoin(events, eq(events.id, groupMembers.eventId))
          .leftJoin(eventTemplates, eq(eventTemplates.id, events.templateId))
          .where(eq(groupMembers.groupId, groupId))
          .orderBy(asc(groupMembers.createdAt), asc(users.id));
        const shared = rows.flatMap((row) => (row.eventId ? [{ userId: row.userId, eventId: row.eventId }] : []));
        const days = await db
          .select({ eventId: eventDays.eventId, date: eventDays.date })
          .from(eventDays)
          .where(
            inArray(
              eventDays.eventId,
              shared.map(({ eventId }) => eventId),
            ),
          )
          .orderBy(asc(eventDays.date));
        const mine = rows.find((row) => row.userId === userId);
        return c.json({
          id: group.id,
          name: group.name,
          isOwner: c.get("isOwner"),
          /** スペース順に並べるための、地区の順。自分のイベントのものを優先する。 */
          hallLabels: mine?.hallLabels?.length ? mine.hallLabels : (rows.find((row) => row.hallLabels?.length)?.hallLabels ?? []),
          members: rows.map((row) => ({
            userId: row.userId,
            name: row.name,
            isOwner: row.userId === group.ownerId,
            /** 共有しているイベント。選んだあとに削除されていたら null。 */
            event: row.eventId
              ? {
                  id: row.eventId,
                  name: row.eventName ?? "",
                  dates: days.filter(({ eventId }) => eventId === row.eventId).map(({ date }) => date),
                }
              : null,
          })),
          entries: await readEntries(db, shared),
        });
      })
      .put("/:groupId", requireOwner, validJson(z.object({ name })), async (c) => {
        const id = c.req.param("groupId");
        await getDb().update(groups).set(c.req.valid("json")).where(eq(groups.id, id));
        return c.json({ id });
      })
      /** グループを消す。それぞれのイベントは、そのまま残る。 */
      .delete("/:groupId", requireOwner, async (c) => {
        const groupId = c.req.param("groupId");
        await getDb().transaction(async (tx) => {
          // 先に全員を外し、同時に頼まれたお使いも、取り消してから消す。
          await tx.delete(groupMembers).where(eq(groupMembers.groupId, groupId));
          await cancelPending(tx, groupId);
          await tx.delete(groups).where(eq(groups.id, groupId));
        });
        return c.body(null, 204);
      })
      /** 共有する自分のイベントを替える。 */
      .put("/:groupId/share", validJson(shareInput), async (c) => {
        const groupId = c.req.param("groupId");
        const userId = c.get("user").id;
        const { eventId } = c.req.valid("json");
        const saved = await getDb().transaction(async (tx) => {
          if (!(await lockMyEvent(tx, eventId, userId))) return false;
          const [before] = await tx
            .select({ eventId: groupMembers.eventId })
            .from(groupMembers)
            .where(isMember(groupId, userId))
            .for("update");
          if (before?.eventId === eventId) return true;
          await tx.update(groupMembers).set({ eventId }).where(isMember(groupId, userId));
          await cancelPending(tx, groupId, userId);
          return true;
        });
        return saved ? c.json({ id: groupId }) : c.json(INVALID, 400);
      })
      /** 作った人がほかの人を外すか、自分から抜ける。作った人は抜けられず、グループを消す。 */
      .delete("/:groupId/members/:userId", async (c) => {
        const userId = z.uuid().safeParse(c.req.param("userId"));
        if (!userId.success) return c.json(MEMBER_NOT_FOUND, 404);
        const isMe = userId.data === c.get("user").id;
        if (!isMe && !c.get("isOwner")) return c.json(OWNER_ONLY, 403);
        if (isMe && c.get("isOwner")) return c.json(INVALID, 400);
        const groupId = c.req.param("groupId");
        const removed = await getDb().transaction(async (tx) => {
          const rows = await tx
            .delete(groupMembers)
            .where(isMember(groupId, userId.data))
            .returning({ id: groupMembers.userId });
          if (rows.length > 0) await cancelPending(tx, groupId, userId.data);
          return rows;
        });
        return removed.length > 0 ? c.body(null, 204) : c.json(MEMBER_NOT_FOUND, 404);
      })
      /** まだ使える招待リンク。 */
      .get("/:groupId/invites", requireOwner, async (c) =>
        c.json(
          await getDb()
            .select({ id: groupInvites.id, token: groupInvites.token, expiresAt: groupInvites.expiresAt })
            .from(groupInvites)
            .where(and(eq(groupInvites.groupId, c.req.param("groupId")), gt(groupInvites.expiresAt, new Date())))
            .orderBy(asc(groupInvites.createdAt), asc(groupInvites.id)),
        ),
      )
      .post("/:groupId/invites", requireOwner, validJson(inviteInput), async (c) => {
        const groupId = c.req.param("groupId");
        const now = Date.now();
        const id = await getDb().transaction(async (tx) => {
          // 行をロックし、同時に作られても数の上限を超えないようにする。
          await tx.select({ id: groups.id }).from(groups).where(eq(groups.id, groupId)).for("update");
          await tx
            .delete(groupInvites)
            .where(and(eq(groupInvites.groupId, groupId), lte(groupInvites.expiresAt, new Date(now))));
          if ((await tx.$count(groupInvites, eq(groupInvites.groupId, groupId))) >= INVITES_MAX) return null;
          const [invite] = await tx
            .insert(groupInvites)
            .values({
              groupId,
              token: randomBytes(32).toString("base64url"),
              expiresAt: new Date(now + c.req.valid("json").days * DAY),
            })
            .returning({ id: groupInvites.id });
          return invite.id;
        });
        if (!id) return c.json({ error: `招待リンクは${INVITES_MAX}個までです。使わないものを取り消してください` }, 422);
        return c.json({ id }, 201);
      })
      .delete("/:groupId/invites/:inviteId", requireOwner, async (c) => {
        const id = z.uuid().safeParse(c.req.param("inviteId"));
        if (!id.success) return c.json(INVITE_NOT_FOUND, 404);
        const deleted = await getDb()
          .delete(groupInvites)
          .where(and(eq(groupInvites.id, id.data), eq(groupInvites.groupId, c.req.param("groupId"))))
          .returning({ id: groupInvites.id });
        return deleted.length > 0 ? c.body(null, 204) : c.json(INVITE_NOT_FOUND, 404);
      })
  );
}

/**
 * 招待された側の API。まだメンバーではない人が使うので、token だけで決める。
 * token が途中の記録に残らないよう、URL ではなく本文で受け取る。
 */
export function inviteRoutes(getDb: () => Database) {
  const usable = (value: string) => and(eq(groupInvites.token, value), gt(groupInvites.expiresAt, new Date()));

  return (
    new Hono<UserEnv>()
      /** 参加する前に見せる、グループの名前とメンバー。リストの中身は、参加するまで見せない。 */
      .post("/preview", validJson(z.object({ token })), async (c) => {
        const db = getDb();
        const [group] = await db
          .select({ groupId: groups.id, name: groups.name })
          .from(groupInvites)
          .innerJoin(groups, eq(groups.id, groupInvites.groupId))
          .where(usable(c.req.valid("json").token));
        if (!group) return c.json(INVITE_NOT_FOUND, 404);
        const members = await db
          .select({ userId: users.id, name: users.name })
          .from(groupMembers)
          .innerJoin(users, eq(users.id, groupMembers.userId))
          .where(eq(groupMembers.groupId, group.groupId))
          .orderBy(asc(groupMembers.createdAt), asc(users.id));
        return c.json({
          ...group,
          members: members.map(({ name }) => name),
          joined: members.some(({ userId }) => userId === c.get("user").id),
        });
      })
      /** 共有する自分のイベントを選んで参加する。すでにメンバーなら、何も変えずに成功とする。 */
      .post("/accept", validJson(shareInput.extend({ token })), async (c) => {
        const userId = c.get("user").id;
        const input = c.req.valid("json");
        const result = await getDb().transaction(async (tx) => {
          // 参加が終わるまで、取り消されないようにする。
          const [invite] = await tx
            .select({ groupId: groupInvites.groupId })
            .from(groupInvites)
            .where(usable(input.token))
            .for("share");
          if (!invite) return "missing";
          const { groupId } = invite;
          // 行をロックし、同時に参加しても人数の上限を超えないようにする。
          await tx.select({ id: groups.id }).from(groups).where(eq(groups.id, groupId)).for("update");
          const joined = await tx.$count(
            groupMembers,
            and(eq(groupMembers.groupId, groupId), eq(groupMembers.userId, userId)),
          );
          if (joined > 0) return { id: groupId };
          if (!(await lockMyEvent(tx, input.eventId, userId))) return "invalid";
          if ((await tx.$count(groupMembers, eq(groupMembers.groupId, groupId))) >= GROUP_MEMBERS_MAX) return "full";
          await tx.insert(groupMembers).values({ groupId, userId, eventId: input.eventId });
          return { id: groupId };
        });
        if (result === "missing") return c.json(INVITE_NOT_FOUND, 404);
        if (result === "invalid") return c.json(INVALID, 400);
        if (result === "full") return c.json({ error: `グループに入れるのは${GROUP_MEMBERS_MAX}人までです` }, 422);
        return c.json(result);
      })
  );
}
