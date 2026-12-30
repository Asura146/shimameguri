"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { DeleteButton } from "@/components/delete-button";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { FieldError } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import type { LoadedEvent } from "@/features/circles/api";
import { arrange } from "@/features/circles/arrange";
import { SpaceText } from "@/features/circles/space-text";
import type { Errand } from "@/features/errands/api";
import { isAccepted } from "@/features/errands/in-day";
import type { EventDetail } from "@/features/events/api";
import { DaySwitch } from "@/features/events/day-switch";
import { useEventParams } from "@/features/events/event-params";
import { formatDate } from "@/features/events/format";
import { LoadStatus, StaleNotice } from "@/features/events/load-status";
import { useSelectedDay } from "@/features/events/selected-day";
import { useCircles } from "@/features/offline/use-records";
import type { Purchase } from "@/features/purchases/api";
import { isMine } from "@/features/purchases/summary";
import { formatSpace } from "@/lib/parser/space";
import { cn } from "@/lib/utils";
import { canEdit } from "@/server/group-rules";
import { deleteMap, deletePin, type Position, putPin, type VenueMap } from "./api";
import { ASKED_LOOKS, askedLook, COLOR_BY, type ColorBy, LOOKS, pinLooks } from "./pin-look";
import { PinItem } from "./pin-item";
import { applyPinChanges, mapsInDay, pagesOf, type PinChange, pinChange } from "./shown-maps";
import { type Spot, spotsInDay, spotsOf } from "./spots";

const VenueMapView = dynamic(() => import("./venue-map"), {
  ssr: false,
  loading: () => <p role="status">マップを開いています…</p>,
});

/** 置く相手を選ぶ一覧に、一度に出す件数。 */
const CHOICES_MAX = 20;

/** URL で指定された、最初に開くページと配置。place は、その配置のピンを置くために開いたこと。 */
type Wanted = { pageId: string | null; exhibitId: string | null; place: boolean };

export function MapPage() {
  const { eventId } = useEventParams();
  const params = useSearchParams();
  const { state, retry } = useCircles(eventId);
  if (state.status !== "ready") return <LoadStatus status={state.status} retry={retry} />;
  const wanted = { pageId: params.get("page"), exhibitId: params.get("exhibit"), place: params.get("place") === "1" };
  return (
    <>
      {state.stale && <StaleNotice retry={retry} />}
      <DaySwitch event={state.data.event} />
      <Maps key={params.toString()} {...state.data} wanted={wanted} reload={retry} />
    </>
  );
}

const requesterText = (requester: string) => `${requester}さんのお使い`;
const nameOf = ({ space, spaceRaw, circle, requester }: Spot) =>
  [space ? formatSpace(space) : spaceRaw, circle.name, requester && `(${requesterText(requester)})`].filter(Boolean).join(" ");
const dayText = (event: EventDetail, { dayId, date }: Spot) =>
  event.days.find(({ id }) => id === dayId)?.label ?? formatDate(date);

function Maps({
  event,
  exhibits,
  purchases,
  errands,
  maps: loaded,
  readAt,
  wanted,
  reload,
}: LoadedEvent & { wanted: Wanted; reload: () => void }) {
  const day = useSelectedDay(event);
  const editable = canEdit(event.role);
  const [changes, setChanges] = useState<PinChange[]>([]);
  const maps = mapsInDay(applyPinChanges(loaded, changes, readAt), day?.id ?? null);
  const pages = pagesOf(maps);

  const [pageId, setPageId] = useState(
    () => wanted.pageId ?? pages.find(({ pins }) => pins.some((pin) => pin.exhibitId === wanted.exhibitId))?.imageId,
  );
  const [colorBy, setColorBy] = useState<ColorBy>("status");
  const [selectedId, setSelectedId] = useState(wanted.place && editable ? null : wanted.exhibitId);
  /** 次に押した位置に、この配置のピンを置く。 */
  const [placingId, setPlacingId] = useState(wanted.place && editable ? wanted.exhibitId : null);
  const [point, setPoint] = useState<Position | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");

  const page = pages.find(({ imageId }) => imageId === pageId) ?? pages[0];
  const inDay = spotsInDay(spotsOf({ event, exhibits, errands }), day?.id ?? null, page?.map.dayId ?? null);
  /** 自分の買い物と、承諾したお使い。 */
  const rows = [...purchases, ...errands.filter(isAccepted)];
  const pinned = page?.pins.flatMap((pin) => {
    const exhibit = inDay.find(({ id }) => id === pin.exhibitId);
    return exhibit ? [{ ...pin, exhibit }] : [];
  });
  const selected = pinned?.find(({ exhibitId }) => exhibitId === selectedId)?.exhibit;
  const placing = inDay.find(({ id }) => id === placingId);
  const lookOf = pinLooks(rows, colorBy);

  const clear = () => {
    setSelectedId(null);
    setPlacingId(null);
    setPoint(null);
    setError("");
  };

  /** at が null ならピンを外す。 */
  const change = async (exhibitId: string, at: Position | null) => {
    if (!page || sending) return;
    setError("");
    setSending(true);
    const result = at
      ? await putPin(event.id, page.imageId, exhibitId, at)
      : { error: await deletePin(event.id, page.imageId, exhibitId) };
    setSending(false);
    if ("error" in result && result.error) {
      setError(result.error);
      return;
    }
    const changed = pinChange({ pageId: page.imageId, exhibitId, at });
    setChanges((before) => [...before, changed]);
    clear();
    if (at) setSelectedId(exhibitId);
    reload();
  };

  const newMapLink = editable && (
    <Link href={`/events/${event.id}/map/new`} className={cn(buttonVariants({ variant: page ? "outline" : "default" }))}>
      マップを登録する
    </Link>
  );
  const mapList = <MapList event={event} maps={maps} reload={reload} />;
  if (!page || !pinned) {
    return (
      <>
        <p>{day && event.days.length > 1 ? `${day.label}のマップは、まだありません。` : "まだマップがありません。"}</p>
        {newMapLink}
        {mapList}
      </>
    );
  }

  const pageName = ({ map, pageNo }: (typeof pages)[number]) => {
    const mapDay = !day && event.days.length > 1 ? event.days.find(({ id }) => id === map.dayId) : undefined;
    return [mapDay?.label, map.name, map.pageCount > 1 && `${pageNo}ページ`].filter(Boolean).join(" ");
  };
  const focused = pinned.find(({ exhibitId }) => exhibitId === wanted.exhibitId);

  return (
    <>
      {pages.length > 1 && (
        <NativeSelect
          aria-label="表示するマップ"
          value={page.imageId}
          onChange={(select) => {
            setPageId(select.target.value);
            setSelectedId(null);
            setPoint(null);
          }}
        >
          {pages.map((candidate) => (
            <NativeSelectOption key={candidate.imageId} value={candidate.imageId}>
              {pageName(candidate)}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      )}
      <p role="status" className="font-bold break-words">
        {sending
          ? "保存しています…"
          : placing
            ? `「${nameOf(placing)}」の位置を押してください`
            : selected
              ? "マップを押すと、ピンの選択を解除します"
              : editable
                ? "マップを押すと、そこにピンを置けます"
                : "ピンを押すと、サークルが出ます"}
      </p>
      {placing && (
        <Button variant="outline" onClick={clear}>
          やめる
        </Button>
      )}
      <VenueMapView
        key={page.imageId}
        eventId={event.id}
        page={page}
        label={pageName(page)}
        pins={pinned.map(({ exhibitId, x, y, exhibit }) => ({
          id: exhibitId,
          x,
          y,
          label: nameOf(exhibit),
          look: exhibit.requester === null ? lookOf(exhibitId) : askedLook(lookOf(exhibitId)),
          selected: exhibitId === (selected?.id ?? placingId),
        }))}
        balloon={
          selected
            ? {
                pinId: selected.id,
                content: (
                  <SelectedPin
                    event={event}
                    exhibit={selected}
                    rows={rows.filter(({ item }) => item.exhibitId === selected.id)}
                    editable={editable}
                    disabled={sending}
                    onMove={() => {
                      clear();
                      setPlacingId(selected.id);
                    }}
                    onRemove={() => void change(selected.id, null)}
                  />
                ),
              }
            : null
        }
        point={point}
        focus={focused ? { x: focused.x, y: focused.y } : null}
        onTap={(at) => {
          if (placing) {
            if (at) void change(placing.id, at);
            return;
          }
          // 吹き出しを閉じるつもりで押したときに、ピンを置く操作を始めない。
          if (selected) {
            clear();
            return;
          }
          if (!at || !editable) return;
          clear();
          setPoint(at);
        }}
        onPin={(exhibitId) => {
          clear();
          setSelectedId(exhibitId);
        }}
      />
      <FieldError>{error}</FieldError>
      {point && (
        <ChooseExhibit
          event={event}
          exhibits={inDay.filter(({ id }) => !pinned.some(({ exhibitId }) => exhibitId === id))}
          disabled={sending}
          onChoose={(exhibitId) => void change(exhibitId, point)}
          onCancel={clear}
        />
      )}
      <Legend colorBy={colorBy} change={setColorBy} hasAsked={pinned.some(({ exhibit }) => exhibit.requester !== null)} />
      {newMapLink}
      {mapList}
    </>
  );
}

/** 選んだピンのサークル。吹き出しの中に出す。Leaflet の CSS が a と p の見た目を決めているので、! で上書きする。 */
function SelectedPin({
  event,
  exhibit,
  rows,
  editable,
  disabled,
  onMove,
  onRemove,
}: {
  event: EventDetail;
  exhibit: Spot;
  rows: (Purchase | Errand)[];
  /** ピンを動かしたり外したり、自分の買い物を記録したりできるか。 */
  editable: boolean;
  disabled: boolean;
  onMove: () => void;
  onRemove: () => void;
}) {
  const { circleId, requester } = exhibit;
  return (
    <div role="region" aria-label="選んだピン" className="flex flex-col gap-2 text-base text-foreground">
      <div>
        {(event.days.length > 1 || !exhibit.dayId) && <span className="text-sm">{dayText(event, exhibit)}</span>}
        <p className="m-0! text-xl font-bold break-words">
          <SpaceText {...exhibit} />
        </p>
        <p className="m-0! font-bold break-words">{exhibit.circle.name}</p>
        {requester && <p className="m-0! text-sm break-words">{requesterText(requester)}</p>}
      </div>
      {rows.length > 0 && (
        <ul aria-label="頒布物" className="flex flex-col gap-3 text-sm">
          {rows.map((row) => (
            <PinItem
              key={row.id}
              eventId={event.id}
              purchase={row}
              // お使いは頼まれた本人なので、いつでも記録できる。自分の買い物は、人に任せている間は見るだけにする。
              recordable={"errand" in row ? editable && isMine(row) : true}
              isErrand={!("errand" in row)}
            />
          ))}
        </ul>
      )}
      <Link
        href={`/events/${event.id}/${circleId ? `circles/${circleId}` : "errands"}`}
        className={cn(buttonVariants(), "text-primary-foreground!")}
      >
        {circleId ? "サークルを開く" : "お使いを開く"}
      </Link>
      {editable && (
        <div className="grid grid-cols-2 gap-2">
          <Button variant="outline" disabled={disabled} onClick={onMove} className="px-1 text-sm">
            位置を変える
          </Button>
          <Button variant="outline" disabled={disabled} onClick={onRemove} className="px-1 text-sm">
            ピンを外す
          </Button>
        </div>
      )}
    </div>
  );
}

/** 押した位置に置くサークルを選ぶ。 */
function ChooseExhibit({
  event,
  exhibits,
  disabled,
  onChoose,
  onCancel,
}: {
  event: EventDetail;
  exhibits: Spot[];
  disabled: boolean;
  onChoose: (exhibitId: string) => void;
  onCancel: () => void;
}) {
  const [search, setSearch] = useState("");
  const dayIds = exhibits.map(({ dayId }) => dayId);
  const found = arrange(exhibits, { dayIds, hall: "", search, sort: "space", ranks: new Map() });
  const showDay = new Set(exhibits.map(({ dayId }) => dayId)).size > 1;
  return (
    <Card role="region" aria-label="ここに置くサークル" className="gap-3 px-4">
      <div className="flex items-center justify-between gap-4">
        <h2 className="font-bold">ここに置くサークル</h2>
        <Button variant="link" size="inline" onClick={onCancel}>
          やめる
        </Button>
      </div>
      {exhibits.length === 0 ? (
        <p>このマップに、まだ置いていないサークルはありません。</p>
      ) : (
        <>
          <Input
            type="search"
            aria-label="置くサークルを探す"
            placeholder="名前・著者名・X ID・スペースで探す"
            value={search}
            onChange={(input) => setSearch(input.target.value)}
          />
          <ul>
            {found.slice(0, CHOICES_MAX).map((exhibit) => (
              <li key={exhibit.id} className="border-t">
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => onChoose(exhibit.id)}
                  className="min-h-12 w-full py-2 text-left break-words outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50"
                >
                  {showDay && <span className="text-sm">{dayText(event, exhibit)} </span>}
                  <span className="font-bold">
                    <SpaceText {...exhibit} />
                  </span>{" "}
                  {exhibit.circle.name}
                  {exhibit.requester && <span className="block text-sm">{requesterText(exhibit.requester)}</span>}
                </button>
              </li>
            ))}
          </ul>
          {found.length === 0 && <p role="status">条件に合うサークルがありません</p>}
          {found.length > CHOICES_MAX && <p className="text-sm">ほかに{found.length - CHOICES_MAX}件あります。検索で絞り込んでください。</p>}
        </>
      )}
    </Card>
  );
}

/** 色分けの切り替えと、色の説明。 */
function Legend({
  colorBy,
  change,
  hasAsked,
}: {
  colorBy: ColorBy;
  change: (colorBy: ColorBy) => void;
  /** 頼まれたお使いのピンがあるか。 */
  hasAsked: boolean;
}) {
  const looks = hasAsked ? [...LOOKS[colorBy], ASKED_LOOKS[colorBy]] : LOOKS[colorBy];
  return (
    <div className="flex flex-col gap-2">
      <ToggleGroup
        aria-label="ピンの色分け"
        variant="outline"
        size="lg"
        value={[colorBy]}
        onValueChange={([next]) => {
          // 選んであるものをもう一度押すと空になる。そのときは変えない。
          if (next) change(next as ColorBy);
        }}
        className="w-full"
      >
        {Object.entries(COLOR_BY).map(([key, label]) => (
          <ToggleGroupItem key={key} value={key} className="flex-1">
            {label}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      <ul aria-label="ピンの色の意味" className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
        {looks.map(({ label, mark, className, square }) => (
          <li key={label} className="flex items-center gap-1.5">
            <span aria-hidden className={cn("flex size-5 items-center justify-center border text-xs font-bold", square ? "rounded-sm" : "rounded-full", className)}>
              {mark}
            </span>
            {label}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** 登録したマップの一覧。編集と削除ができる。 */
function MapList({ event, maps, reload }: { event: EventDetail; maps: VenueMap[]; reload: () => void }) {
  const editable = canEdit(event.role);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState("");
  if (maps.length === 0) return null;

  const remove = async (mapId: string) => {
    setError("");
    setDeleting(true);
    const failure = await deleteMap(event.id, mapId);
    setDeleting(false);
    if (failure) setError(failure);
    else reload();
  };

  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-xl font-bold">登録したマップ</h2>
      <ul className="flex flex-col gap-3">
        {maps.map(({ id, name, dayId, pageCount, pages }) => (
          <li key={id}>
            <Card className="gap-2 px-4">
              <div className="flex items-start justify-between gap-4">
                <p className="min-w-0 font-bold break-words">{name}</p>
                {editable && (
                  <Link
                    href={`/events/${event.id}/map/${id}`}
                    aria-label={`${name}を編集`}
                    className={cn(buttonVariants({ variant: "link", size: "inline" }), "-my-2.5")}
                  >
                    編集
                  </Link>
                )}
              </div>
              <p className="text-sm">
                {event.days.length > 1 && `${event.days.find((day) => day.id === dayId)?.label ?? "全日共通"}・`}
                {pageCount}ページ
              </p>
              {pages.length < pageCount && (
                <p className="text-sm text-destructive">
                  {pages.length}ページまでしか登録できていません。削除して、登録し直してください。
                </p>
              )}
              {editable && (
                <DeleteButton
                  title={`マップ「${name}」を削除しますか?`}
                  description="このマップに置いたピンも消えます。元に戻せません。"
                  disabled={deleting}
                  onDelete={() => remove(id)}
                >
                  このマップを削除
                </DeleteButton>
              )}
            </Card>
          </li>
        ))}
      </ul>
      <FieldError>{error}</FieldError>
    </section>
  );
}
