import type { InferRequestType, InferResponseType } from "hono/client";
import { saveCurrentUser } from "@/features/auth/current-user";
import { loadEvents } from "@/features/events/api";
import { api, remove, type SaveResult, save } from "@/lib/api-client";

const groupApi = api.groups[":groupId"];

export type GroupSummary = InferResponseType<typeof api.groups.$get, 200>[number];
export type GroupDetail = InferResponseType<typeof groupApi.$get, 200>;
export type GroupMember = GroupDetail["members"][number];
/** 1人が登録した、1日分の配置と頒布物。 */
export type GroupEntry = GroupDetail["entries"][number];
export type Invite = InferResponseType<typeof groupApi.invites.$get, 200>[number];
export type InvitePreview = InferResponseType<typeof api.invites.preview.$post, 200>;
type CreateInput = InferRequestType<typeof api.groups.$post>["json"];
type InviteInput = InferRequestType<typeof groupApi.invites.$post>["json"];
type CopyInput = InferRequestType<(typeof api.events)[":eventId"]["copies"]["$post"]>["json"];
type Copied = InferResponseType<(typeof api.events)[":eventId"]["copies"]["$post"], 200>;

export async function loadGroups(): Promise<GroupSummary[]> {
  const res = await api.groups.$get();
  if (!res.ok) throw new Error("グループの一覧を読めない");
  return res.json();
}

/** グループと、全員のリスト。見つからなければ null。 */
export async function loadGroup(groupId: string): Promise<GroupDetail | null> {
  const res = await groupApi.$get({ param: { groupId } });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error("グループを読めない");
  return res.json();
}

/** 設定の画面に要るものをまとめて読む。招待リンクは、作った人だけが読める。 */
export async function loadGroupSettings(groupId: string) {
  const [group, mine] = await Promise.all([loadGroup(groupId), loadEvents()]);
  if (!group) return null;
  if (!group.isOwner) return { group, mine, invites: [] as Invite[] };
  const res = await groupApi.invites.$get({ param: { groupId } });
  if (!res.ok) throw new Error("招待リンクを読めない");
  return { group, mine, invites: await res.json() };
}

export const createGroup = (json: CreateInput) => save("グループ", () => api.groups.$post({ json }));

export const renameGroup = (groupId: string, name: string) =>
  save("グループ", () => groupApi.$put({ param: { groupId }, json: { name } }));

export const deleteGroup = (groupId: string) => remove("グループ", () => groupApi.$delete({ param: { groupId } }));

export const shareEvent = (groupId: string, eventId: string) =>
  save("グループ", () => groupApi.share.$put({ param: { groupId }, json: { eventId } }));

/** メンバーを外す。自分を渡すと、グループから抜ける。 */
export const removeMember = (groupId: string, userId: string) =>
  remove("メンバー", () => groupApi.members[":userId"].$delete({ param: { groupId, userId } }));

export const createInvite = (groupId: string, json: InviteInput) =>
  save("招待リンク", () => groupApi.invites.$post({ param: { groupId }, json }));

export const deleteInvite = (groupId: string, inviteId: string) =>
  remove("招待リンク", () => groupApi.invites[":inviteId"].$delete({ param: { groupId, inviteId } }));

/** 招待されたグループと、共有できる自分のイベントを読む。使えないリンクなら null。 */
export async function loadInvite(token: string) {
  const res = await api.invites.preview.$post({ json: { token } });
  // 端末の記録だけが残っていて、ログインは切れていた。ログインの案内に替える。
  if ((res.status as number) === 401) saveCurrentUser(null);
  if (res.status === 404 || (res.status as number) === 400) return null;
  if (!res.ok) throw new Error("招待を読めない");
  const invite: InvitePreview = await res.json();
  return { invite, mine: await loadEvents() };
}

export const acceptInvite = (token: string, eventId: string) =>
  save("グループ", () => api.invites.accept.$post({ json: { token, eventId } }));

/** グループの人のサークルを、自分のイベントに取り込む。 */
export async function copyCircle(
  eventId: string,
  json: CopyInput,
): Promise<Copied | Extract<SaveResult, { error: string }>> {
  const result = await save("取り込み", () => api.events[":eventId"].copies.$post({ param: { eventId }, json }));
  // 成功したときの応答には、取り込んだ数なども入っている。
  return "error" in result ? result : (result as Copied);
}
