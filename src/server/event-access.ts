import { and, eq, exists } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { Database } from "./db";
import { eventMembers, groupMembers } from "./db/schema";
import type { EventRole } from "./group-rules";

/**
 * その人が、イベントで何をできるか。開けなければ null。
 * 持ち主のほかに、持ち主がこのイベントを共有しているグループの人が、見るだけで開ける。
 */
export async function eventRole(db: Database, eventId: string, userId: string): Promise<EventRole | null> {
  const owned = await db.$count(
    eventMembers,
    and(eq(eventMembers.eventId, eventId), eq(eventMembers.userId, userId), eq(eventMembers.role, "owner")),
  );
  if (owned > 0) return "owner";
  const me = alias(groupMembers, "me");
  const shared = await db
    .select({ groupId: groupMembers.groupId })
    .from(groupMembers)
    .where(
      and(
        eq(groupMembers.eventId, eventId),
        exists(
          db
            .select({ id: me.groupId })
            .from(me)
            .where(and(eq(me.groupId, groupMembers.groupId), eq(me.userId, userId))),
        ),
      ),
    )
    .limit(1);
  return shared.length > 0 ? "viewer" : null;
}
