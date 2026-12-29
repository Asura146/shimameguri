"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { DeleteButton } from "@/components/delete-button";
import { useAction } from "@/components/use-action";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { FieldError } from "@/components/ui/field";
import { Label } from "@/components/ui/label";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { loadCircle, type LoadedEvent } from "@/features/circles/api";
import { SpaceText } from "@/features/circles/space-text";
import { DaySwitch } from "@/features/events/day-switch";
import { useEventParams } from "@/features/events/event-params";
import { formatDate } from "@/features/events/format";
import { LoadStatus, StaleNotice } from "@/features/events/load-status";
import { selectDay, useSelectedDay } from "@/features/events/selected-day";
import { discardLoaded } from "@/features/events/use-load";
import { loadGroup } from "@/features/groups/api";
import { Thumbnail } from "@/features/images/thumbnail";
import { ErrandPinLinks } from "@/features/maps/pin-links";
import { SyncStatus } from "@/features/offline/sync-status";
import { useCircles } from "@/features/offline/use-records";
import { AmountText } from "@/features/purchases/amount-text";
import type { Purchase } from "@/features/purchases/api";
import { statusText } from "@/features/purchases/labels";
import { RecordFields } from "@/features/purchases/record-fields";
import { cn } from "@/lib/utils";
import { acceptErrands, answerErrand, type Errand, handOver, loadWaitingErrands } from "./api";
import { ErrandPlace, TermsText } from "./errand-info";
import { countWaiting, errandsInDay, groupReceived } from "./in-day";
import { errandText, requestHref } from "./request-link";

type Tab = "received" | "requested";

/** 依頼と返事のあとに呼ぶ。ほかの画面で前に読んだ内容を出さないようにする。 */
const discardOthers = () => discardLoaded(loadCircle, loadGroup, loadWaitingErrands);

export function ErrandsPage() {
  const { eventId } = useEventParams();
  const { state, retry } = useCircles(eventId);
  // 頼んだあとに開いたときは、頼んだほうを出す。
  const params = useSearchParams();
  const wanted: Tab = params.get("tab") === "requested" ? "requested" : "received";
  // 通知から開いたときは、そのお使いの開催日を選ぶ。あとで選び直した日が戻らないよう、URL からは消す。
  const wantedDay = params.get("day");
  useEffect(() => {
    if (!wantedDay) return;
    selectDay(eventId, wantedDay);
    window.history.replaceState(null, "", "?tab=requested");
  }, [eventId, wantedDay]);
  const [picked, setPicked] = useState<Tab | null>(null);
  // 画面を離れても状態は残るので、次に開いたときに選び直せるようにする。
  useEffect(() => () => setPicked(null), []);
  if (state.status !== "ready") return <LoadStatus status={state.status} retry={retry} />;
  const tab = picked ?? wanted;
  const { event, errands } = state.data;
  const waiting = countWaiting(errands);
  const reload = () => {
    discardOthers();
    retry();
  };
  return (
    <>
      {state.stale && <StaleNotice retry={retry} />}
      <DaySwitch event={event} />
      <ToggleGroup
        aria-label="お使いの種類"
        variant="outline"
        size="lg"
        value={[tab]}
        onValueChange={([value]) => {
          if (value) setPicked(value as Tab);
        }}
        className="w-full"
      >
        <ToggleGroupItem value="received" className="flex-1">
          頼まれた{waiting > 0 && `(返事待ち ${waiting})`}
        </ToggleGroupItem>
        <ToggleGroupItem value="requested" className="flex-1">
          頼んだ
        </ToggleGroupItem>
      </ToggleGroup>
      <SyncStatus>
        <Link href={`/events/${event.id}/settlements`} className={buttonVariants({ variant: "link", size: "inline" })}>
          立替の精算
        </Link>
      </SyncStatus>
      {tab === "received" ? (
        <Received event={event} errands={errands} maps={state.data.maps} reload={reload} />
      ) : (
        <Requested {...state.data} reload={reload} />
      )}
    </>
  );
}

function Received({ event, errands, maps, reload }: Pick<LoadedEvent, "event" | "errands" | "maps"> & { reload: () => void }) {
  const day = useSelectedDay(event);
  const shown = errandsInDay(errands, event.days, day);
  const groups = groupReceived(shown);
  // タブの件数は全日程の合計なので、選んだ日に出ていない分があることを知らせる。
  const waitingElsewhere = countWaiting(errands) - countWaiting(shown);
  return (
    <>
      {waitingElsewhere > 0 && (
        <Alert className="flex items-center justify-between gap-4 py-1">
          <AlertDescription className="min-w-0 break-words text-foreground">
            ほかの日に、返事をしていないお使いが{waitingElsewhere}件あります
          </AlertDescription>
          <Button variant="link" size="inline" className="shrink-0" onClick={() => selectDay(event.id, null)}>
            全日程を見る
          </Button>
        </Alert>
      )}
      {groups.length === 0 ? (
        <p>{shown.length < errands.length ? "この日に頼まれたお使いはありません。" : "頼まれたお使いはありません。"}</p>
      ) : (
        <ul aria-label="頼まれたお使い" className="flex flex-col gap-3">
          {groups.map((group) => (
            <li key={group[0].item.exhibitId}>
              <ReceivedCard event={event} errands={group} maps={maps} reload={reload} />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

/** 同じ人から頼まれた、同じ配置のお使い。場所とお品書きは、まとめて1回だけ出す。 */
function ReceivedCard({ event, errands, maps, reload }: Pick<LoadedEvent, "event" | "errands" | "maps"> & { reload: () => void }) {
  const [place] = errands;
  const waiting = errands.filter(({ requestStatus }) => requestStatus === "pending");
  return (
    <Card className="gap-0 px-4 pb-1">
      <p className="text-sm">
        {formatDate(place.date)}
        {!event.days.some(({ date }) => date === place.date) && (
          <span className="text-destructive">(このイベントに無い日です)</span>
        )}
      </p>
      <ErrandPlace errand={place} />
      <ErrandPinLinks event={event} errands={errands} maps={maps} />
      {waiting.length > 1 && <AcceptAll errands={waiting} reload={reload} />}
      <ul>
        {errands.map((errand) => (
          <li key={errand.id} className="flex flex-col gap-2 border-t py-3">
            <ReceivedRow eventId={event.id} errand={errand} reload={reload} />
          </li>
        ))}
      </ul>
    </Card>
  );
}

/** 同じ人から頼まれた、同じ配置の返事待ちを、まとめて承諾する。 */
function AcceptAll({ errands, reload }: { errands: Errand[]; reload: () => void }) {
  const { sending, error, run } = useAction();
  const [{ circleName }] = errands;
  return (
    <div className="flex flex-col gap-2 pb-3">
      <Button
        aria-label={`「${circleName}」のお使いを${errands.length}件まとめて承諾する`}
        disabled={sending}
        onClick={() => void run(() => acceptErrands(errands), reload)}
      >
        {errands.length}件まとめて承諾する
      </Button>
      <FieldError>{error}</FieldError>
    </div>
  );
}

function ReceivedRow({
  eventId,
  errand,
  reload,
}: {
  /** 自分のイベント。 */
  eventId: string;
  errand: Errand;
  reload: () => void;
}) {
  const { id, item, requestStatus, requester, status, version, handedOver } = errand;
  const { sending, error, run } = useAction();
  const answer = (accept: boolean) => void run(() => answerErrand(id, accept, version), reload);
  if (requestStatus === "cancelled") {
    return (
      <>
        <p className="font-bold break-words">{item.title}</p>
        <p className="text-sm break-words">{requester.name}さんがお使いを取り消しました</p>
      </>
    );
  }
  return (
    <>
      <div className="flex items-start gap-4">
        {item.imageId && <Thumbnail eventId={errand.eventId} imageId={item.imageId} alt={`${item.title}の画像`} />}
        <div className="min-w-0">
          <p className="font-bold break-words">{item.title}</p>
          <p className="text-sm">
            <AmountText purchase={errand} />
          </p>
          <TermsText {...errand} />
        </div>
      </div>
      {requestStatus === "pending" ? (
        <div className="grid grid-cols-2 gap-3">
          <Button aria-label={`${item.title}のお使いを承諾する`} disabled={sending} onClick={() => answer(true)}>
            承諾する
          </Button>
          <Button aria-label={`${item.title}のお使いを辞退する`} variant="outline" disabled={sending} onClick={() => answer(false)}>
            辞退する
          </Button>
        </div>
      ) : (
        <>
          <RecordFields eventId={eventId} purchase={errand} isErrand />
          {status === "bought" ? (
            <Handover errandId={id} title={item.title} handedOver={handedOver} reload={reload} />
          ) : (
            <DeleteButton
              title={`「${item.title}」のお使いを辞退しますか?`}
              description={`${requester.name}さんは、自分で買うか、ほかの人に頼み直すことになります。`}
              action="辞退する"
              disabled={sending}
              onDelete={() => answer(false)}
            >
              やっぱり辞退する
            </DeleteButton>
          )}
        </>
      )}
      <FieldError>{error}</FieldError>
    </>
  );
}

/** 受け渡しが済んだか。頼んだ人と買った人の、どちらの画面にも置く。 */
function Handover({
  errandId,
  title,
  handedOver,
  reload,
}: {
  errandId: string;
  title: string;
  handedOver: boolean;
  reload: () => void;
}) {
  const { sending, error, run } = useAction();
  return (
    <>
      <Label className="min-h-11 font-normal">
        <Checkbox
          aria-label={`${title}を受渡済にする`}
          checked={handedOver}
          disabled={sending}
          onCheckedChange={(checked) => void run(() => handOver(errandId, checked), reload)}
        />
        受け渡しが済んだ
      </Label>
      <FieldError>{error}</FieldError>
    </>
  );
}

function Requested({ event, exhibits, purchases, reload }: LoadedEvent & { reload: () => void }) {
  const day = useSelectedDay(event);
  const groups = exhibits
    .filter(({ dayId }) => !day || dayId === day.id)
    .map((exhibit) => ({
      exhibit,
      rows: purchases.flatMap((purchase) =>
        purchase.item.exhibitId === exhibit.id && purchase.errand ? [{ purchase, errand: purchase.errand }] : [],
      ),
    }))
    .filter(({ rows }) => rows.length > 0);
  if (groups.length === 0) {
    return (
      <p>
        {event.inGroup
          ? "頼んだお使いはありません。購入リストかサークルの画面で、頒布物ごとに頼めます。"
          : "頼んだお使いはありません。グループにこのイベントを共有すると、メンバーに頼めるようになります。"}
      </p>
    );
  }
  return (
    <ul aria-label="頼んだお使い" className="flex flex-col gap-3">
      {groups.map(({ exhibit, rows }) => (
        <li key={exhibit.id}>
          <Card className="gap-0 px-4 pb-1">
            <p className="text-sm">{formatDate(exhibit.date)}</p>
            <p className="text-2xl font-bold break-words">
              <SpaceText {...exhibit} />
            </p>
            <p className="pb-2 font-bold break-words">{exhibit.circle.name}</p>
            <ul>
              {rows.map(({ purchase, errand }) => (
                <li key={purchase.id} className="flex flex-col gap-1 border-t py-3">
                  <RequestedRow eventId={event.id} purchase={purchase} errand={errand} reload={reload} />
                </li>
              ))}
            </ul>
          </Card>
        </li>
      ))}
    </ul>
  );
}

function RequestedRow({
  eventId,
  purchase,
  errand,
  reload,
}: {
  eventId: string;
  purchase: Purchase;
  errand: NonNullable<Purchase["errand"]>;
  reload: () => void;
}) {
  const { id, item, status } = purchase;
  const isBought = errand.requestStatus === "accepted" && status === "bought";
  return (
    <>
      <p className="font-bold break-words">{item.title}</p>
      <p className="text-sm">
        <AmountText purchase={purchase} />
      </p>
      <TermsText {...errand} />
      <p className="font-bold break-words">{errandText(errand)}</p>
      {errand.requestStatus === "accepted" && <p className="text-sm font-bold">{statusText(purchase)}</p>}
      {isBought ? (
        <Handover errandId={errand.id} title={item.title} handedOver={errand.handedOver} reload={reload} />
      ) : (
        (errand.requestStatus !== "declined" || status === "planned") && (
          <Link
            href={requestHref(eventId, id)}
            aria-label={`${item.title}の${errand.requestStatus === "declined" ? "お使いをほかの人に頼む" : "お使いを変更・取り消し"}`}
            className={cn(buttonVariants({ variant: "outline" }))}
          >
            {errand.requestStatus === "declined" ? "ほかの人に頼む" : "変更・取り消し"}
          </Link>
        )
      )}
    </>
  );
}
