"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { BackLink } from "@/components/back-link";
import { SelectField } from "@/components/form-parts";
import { buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { NativeSelectOption } from "@/components/ui/native-select";
import { useCurrentUser } from "@/features/auth/current-user";
import { SpaceText } from "@/features/circles/space-text";
import { formatDate, formatYen, today } from "@/features/events/format";
import { LoadStatus, StaleNotice } from "@/features/events/load-status";
import { useLoad } from "@/features/events/use-load";
import { PRIORITY_LABELS, STATUS_LABELS } from "@/features/purchases/labels";
import { cn } from "@/lib/utils";
import { type GroupDetail, type GroupEntry, type GroupMember, loadGroup } from "./api";
import { useRememberGroup } from "./event-back-link";
import { mergeEntries, type Spot } from "./merge";

export function GroupBackLink() {
  const { groupId } = useParams<{ groupId: string }>();
  return <BackLink href={`/groups/${groupId}`}>グループ</BackLink>;
}

export function GroupPage() {
  const { groupId } = useParams<{ groupId: string }>();
  const { state, retry } = useLoad(loadGroup, groupId);
  useRememberGroup(groupId);
  if (state.status !== "ready") {
    return <LoadStatus status={state.status} retry={retry} target="グループ" />;
  }
  const group = state.data;
  return (
    <>
      {state.stale && <StaleNotice retry={retry} />}
      <div className="flex items-start justify-between gap-4">
        <h1 className="min-w-0 text-2xl font-bold break-words">{group.name}</h1>
        <Link
          href={`/groups/${group.id}/settings`}
          className={cn(buttonVariants({ variant: "link", size: "inline" }), "-my-1.5")}
        >
          {group.isOwner ? "招待・設定" : "設定"}
        </Link>
      </div>
      <Members group={group} />
      <SharedList key={group.id} group={group} />
    </>
  );
}

/** それぞれのイベントへの入口。会場マップは人によって違うので、その人のイベントから見る。 */
function Members({ group }: { group: GroupDetail }) {
  const me = useCurrentUser()?.id;
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-xl font-bold">メンバー</h2>
      <ul className="flex flex-col gap-3">
        {group.members.map(({ userId, name, event }) => (
          <li key={userId}>
            <Card className="gap-2 px-4">
              <p className="font-bold break-words">
                {name}
                {userId === me && "(自分)"}
              </p>
              {event ? (
                <>
                  <p className="text-sm break-words">
                    {event.name}・{event.dates.map(formatDate).join("、")}
                  </p>
                  <div className="grid grid-cols-2 gap-3">
                    <Link
                      href={`/events/${event.id}`}
                      aria-label={`${name}のリスト`}
                      className={cn(buttonVariants({ variant: "outline" }))}
                    >
                      リスト
                    </Link>
                    <Link
                      href={`/events/${event.id}/map`}
                      aria-label={`${name}のマップ`}
                      className={cn(buttonVariants({ variant: "outline" }))}
                    >
                      マップ
                    </Link>
                  </div>
                </>
              ) : (
                <p className="text-sm">
                  共有しているイベントがありません。
                  {userId === me && "設定から選んでください。"}
                </p>
              )}
            </Card>
          </li>
        ))}
      </ul>
    </section>
  );
}

function SharedList({ group }: { group: GroupDetail }) {
  const dates = [...new Set(group.members.flatMap(({ event }) => event?.dates ?? []))].toSorted();
  // 当日は、その日のものだけを出しておく。
  const [wantedDate, setDate] = useState(() => today());
  const [wantedUser, setUser] = useState("");
  const [onlyLeft, setOnlyLeft] = useState(false);
  // 選んだあとに無くなっていたら、絞り込まない。
  const date = dates.includes(wantedDate) ? wantedDate : "";
  const userId = group.members.some((member) => member.userId === wantedUser) ? wantedUser : "";
  const shown = group.entries
    .filter((entry) => (!date || entry.date === date) && (!userId || entry.userId === userId))
    .map((entry) => (onlyLeft ? { ...entry, items: entry.items.filter(({ status }) => status === "planned") } : entry))
    .filter(({ items }) => !onlyLeft || items.length > 0);
  const spots = mergeEntries(shown, group.hallLabels);

  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-xl font-bold">みんなの買い物リスト</h2>
      <div className="grid grid-cols-2 gap-3">
        {dates.length > 1 && (
          <SelectField label="開催日" value={date} onChange={(change) => setDate(change.target.value)}>
            <NativeSelectOption value="">すべて</NativeSelectOption>
            {dates.map((value) => (
              <NativeSelectOption key={value} value={value}>
                {formatDate(value)}
              </NativeSelectOption>
            ))}
          </SelectField>
        )}
        <SelectField label="メンバー" value={userId} onChange={(change) => setUser(change.target.value)}>
          <NativeSelectOption value="">全員</NativeSelectOption>
          {group.members.map((member) => (
            <NativeSelectOption key={member.userId} value={member.userId}>
              {member.name}
            </NativeSelectOption>
          ))}
        </SelectField>
        <SelectField
          label="購入状況"
          value={onlyLeft ? "planned" : ""}
          onChange={(change) => setOnlyLeft(change.target.value === "planned")}
        >
          <NativeSelectOption value="">すべて</NativeSelectOption>
          <NativeSelectOption value="planned">未購入だけ</NativeSelectOption>
        </SelectField>
      </div>
      <p role="status">
        {spots.length > 0
          ? `${spots.length}サークル`
          : group.entries.length > 0
            ? "条件に合うサークルがありません"
            : "まだ誰もサークルを登録していません"}
      </p>
      <ul aria-label="みんなの買い物リスト" className="flex flex-col gap-3">
        {spots.map((spot) => (
          <li key={spot.entries[0].exhibitId}>
            <SpotCard spot={spot} members={group.members} showDate={!date && dates.length > 1} />
          </li>
        ))}
      </ul>
    </section>
  );
}

/** サークル1つと、それを登録した人ごとの買うもの。 */
function SpotCard({ spot, members, showDate }: { spot: Spot<GroupEntry>; members: GroupMember[]; showDate: boolean }) {
  const me = useCurrentUser()?.id;
  return (
    <Card className="gap-0 px-4 pt-3 pb-0">
      <div className="pb-2">
        {showDate && <p className="text-sm">{formatDate(spot.date)}</p>}
        <p className="text-lg font-bold break-words">
          <SpaceText {...spot} />
        </p>
        <p className="font-bold break-words">{spot.name}</p>
      </div>
      <ul>
        {spot.entries.map(({ exhibitId, eventId, userId, circle, items }) => {
          const name = members.find((member) => member.userId === userId)?.name ?? "";
          return (
            <li key={exhibitId} className="border-t py-2">
              <Link
                href={`/events/${eventId}/circles/${circle.id}`}
                aria-label={`${name}の「${circle.name}」を開く`}
                className={cn(buttonVariants({ variant: "link", size: "inline" }), "max-w-full")}
              >
                <span className="truncate">
                  {name}
                  {userId === me && "(自分)"}
                </span>
              </Link>
              {items.length === 0 && <p className="text-sm">頒布物は、まだ登録していません</p>}
              <ul>
                {items.map((item) => (
                  <li key={item.id} className="py-1 text-sm">
                    <span className="font-bold break-words">{item.title}</span>
                    <span className="block">
                      {item.price === null ? "価格未入力" : formatYen(item.price)} × {item.qty}・{PRIORITY_LABELS[item.priority]}・
                      <span className="font-bold">
                        {STATUS_LABELS[item.status]}
                        {item.status === "bought" && item.paidAmount !== null && `(支払額 ${formatYen(item.paidAmount)})`}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
