"use client";

import { ChevronDownIcon } from "lucide-react";
import { useParams } from "next/navigation";
import { type ReactNode, useState } from "react";
import { BackLink } from "@/components/back-link";
import { DeleteButton } from "@/components/delete-button";
import { useAction } from "@/components/use-action";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { FieldError } from "@/components/ui/field";
import { SpaceText } from "@/features/circles/space-text";
import { errandsInDay } from "@/features/errands/in-day";
import type { EventDetail } from "@/features/events/api";
import { DaySwitch } from "@/features/events/day-switch";
import { formatDate, formatYen } from "@/features/events/format";
import { LoadStatus, StaleNotice } from "@/features/events/load-status";
import { useSelectedDay } from "@/features/events/selected-day";
import { useLoad } from "@/features/events/use-load";
import { SyncStatus } from "@/features/offline/sync-status";
import { type Account, cancelSettlement, loadSettlements, settle, type Settlement } from "./api";
import { balanceText, changeText, formatTime, historyOf } from "./labels";

const useEventId = () => useParams<{ eventId: string }>().eventId;

export function SettlementsBackLink() {
  return <BackLink href={`/events/${useEventId()}/errands`}>お使い</BackLink>;
}

export function SettlementsPage() {
  const { state, retry } = useLoad(loadSettlements, useEventId());
  if (state.status !== "ready") return <LoadStatus status={state.status} retry={retry} />;
  const { event, accounts } = state.data;
  const received = accounts.filter(({ isAssignee }) => isAssignee);
  const requested = accounts.filter(({ isAssignee }) => !isAssignee);
  return (
    <>
      {state.stale && <StaleNotice retry={retry} />}
      <DaySwitch event={event} />
      <SyncStatus>お金のやりとりは、アプリの外で行います</SyncStatus>
      {accounts.length === 0 && <p>立替はありません。お使いで買ったものを記録すると、ここに相手ごとの金額が出ます。</p>}
      <Section title="自分が立て替えた" event={event} accounts={received} reload={retry} />
      <Section title="立て替えてもらった" event={event} accounts={requested} reload={retry} />
    </>
  );
}

type Shared = { event: EventDetail; reload: () => void };

function Section({ title, accounts, ...shared }: Shared & { title: string; accounts: Account[] }) {
  if (accounts.length === 0) return null;
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-xl font-bold">{title}</h2>
      <ul aria-label={title} className="flex flex-col gap-3">
        {accounts.map((account) => (
          <li key={`${account.eventId}/${account.assigneeId}`}>
            <AccountCard account={account} {...shared} />
          </li>
        ))}
      </ul>
    </section>
  );
}

function AccountCard({ account, event, reload }: Shared & { account: Account }) {
  const { partner, balance, paid, settled, unknownPaid, settlements } = account;
  const active = settlements.filter(({ cancelledAt }) => !cancelledAt);
  const history = historyOf(account);
  return (
    <Card className="gap-3 px-4">
      <div>
        <p className="font-bold break-words">{partner.name}さん</p>
        <p className="text-2xl font-bold">{balanceText(account)}</p>
        <p className="text-sm">
          {event.days.length > 1 ? "全日程の立替" : "立替"} {formatYen(paid)}・精算済み {formatYen(settled)}
        </p>
        {unknownPaid > 0 && <p className="text-sm text-destructive">ほか支払額未入力 {unknownPaid}件</p>}
        {active.length > 0 && balance !== 0 && <p className="text-sm">精算のあとに、立替の金額が変わっています</p>}
      </div>
      {/* 金額が変わったら別の精算になるので、id も作り直す。 */}
      {balance !== 0 && <SettleButton key={`${balance}/${settlements.length}`} account={account} reload={reload} />}
      {active.length > 0 && (
        <ul aria-label={`${partner.name}さんとの精算`}>
          {active.map((settlement) => (
            <li key={settlement.id} className="flex flex-col gap-2 border-t py-3">
              <SettlementRow account={account} settlement={settlement} reload={reload} />
            </li>
          ))}
        </ul>
      )}
      <Details title="立替の内訳">
        <Breakdown event={event} account={account} />
      </Details>
      {history.length > 0 && (
        <Details title="変更の履歴">
          <ul className="flex flex-col gap-3 pb-2 text-sm">
            {history.map((entry) => (
              <li key={`${entry.kind}/${entry.id}`} className="break-words">
                <p>{formatTime(entry.at)}</p>
                {entry.kind === "change" ? (
                  <p>
                    {entry.change.title}: <span className="font-bold">{changeText(entry.change)}</span>
                  </p>
                ) : (
                  <p>
                    {formatTime(entry.settlement.settledAt)}の精算 {formatYen(entry.settlement.amount)}を
                    {byText(account, entry.settlement.cancelledById)}取り消した
                  </p>
                )}
              </li>
            ))}
          </ul>
        </Details>
      )}
    </Card>
  );
}

/** 2人のうち、どちらがしたか。 */
const byText = ({ partner }: Account, userId: string | null) =>
  userId && `${userId === partner.id ? `${partner.name}さん` : "自分"}が`;

function SettleButton({ account, reload }: { account: Account; reload: () => void }) {
  const [id] = useState(() => crypto.randomUUID());
  const { sending, error, run } = useAction();
  const amount = formatYen(Math.abs(account.balance));
  return (
    <>
      <Button
        aria-label={`${account.partner.name}さんとの${amount}を精算済みにする`}
        disabled={sending}
        onClick={() => void run(() => settle(id, account), reload)}
      >
        {amount}を精算済みにする
      </Button>
      <FieldError>{error}</FieldError>
    </>
  );
}

function SettlementRow({ account, settlement, reload }: { account: Account; settlement: Settlement; reload: () => void }) {
  const { sending, error, run } = useAction();
  const { id, amount, isRefund, settledAt, recordedById } = settlement;
  return (
    <>
      <p className="text-sm">
        {formatTime(settledAt)}に{byText(account, recordedById)}記録
      </p>
      <p className="font-bold">
        {formatYen(amount)}を{isRefund ? "返金済み" : "精算済み"}
      </p>
      <DeleteButton
        title={`${formatYen(amount)}の精算を取り消しますか?`}
        description="精算していない金額に戻ります。取り消したことは、履歴に残ります。"
        action="取り消す"
        disabled={sending}
        onDelete={() => void run(() => cancelSettlement(id), reload)}
      >
        精算を取り消す
      </DeleteButton>
      <FieldError>{error}</FieldError>
    </>
  );
}

function Breakdown({ event, account }: { event: EventDetail; account: Account }) {
  const day = useSelectedDay(event);
  const items = errandsInDay(account.items, event.days, day);
  if (items.length === 0) return <p className="pb-2 text-sm">{day ? "この日の立替はありません。" : "立替はありません。"}</p>;
  return (
    <ul>
      {items.map((item) => (
        <li key={item.id} className="flex items-start justify-between gap-4 border-t py-2 text-sm">
          <div className="min-w-0 break-words">
            <p className="font-bold">
              {item.title} × {item.qty}
            </p>
            <p>
              {formatDate(item.date)} <SpaceText {...item} /> {item.circleName}
            </p>
            {item.handedOver && <p>受渡済</p>}
          </div>
          <p className="shrink-0 font-bold">{item.paidAmount === null ? "未入力" : formatYen(item.paidAmount)}</p>
        </li>
      ))}
    </ul>
  );
}

function Details({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Collapsible className="border-t">
      <CollapsibleTrigger className="group flex min-h-11 w-full items-center justify-between text-sm font-bold outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
        {title}
        <ChevronDownIcon aria-hidden className="size-5 text-muted-foreground transition-transform group-data-panel-open:rotate-180" />
      </CollapsibleTrigger>
      <CollapsibleContent>{children}</CollapsibleContent>
    </Collapsible>
  );
}
