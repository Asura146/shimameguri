"use client";

import { type FormEvent, useRef, useState } from "react";
import { DeleteButton } from "@/components/delete-button";
import { AlreadyCreated, SelectField, SubmitButton, TextField } from "@/components/form-parts";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { FieldError, FieldLegend, FieldSet } from "@/components/ui/field";
import { NativeSelectOption } from "@/components/ui/native-select";
import { useSending } from "@/components/use-sending";
import { type LoadedEvent, loadCircle, loadCircles } from "@/features/circles/api";
import { parseXHandle } from "@/features/circles/parse-input";
import { canPick, isHalfPicked, SpaceInput, SpaceModeSwitch, type SpaceValue } from "@/features/circles/space-input";
import { useSpaceMode } from "@/features/circles/space-mode";
import { formatDate, formatYen, parseYen } from "@/features/events/format";
import { useSelectedDay } from "@/features/events/selected-day";
import { discardLoaded } from "@/features/events/use-load";
import { uploadImage } from "@/features/images/api";
import { KIND_LABELS, PRIORITY_LABELS } from "@/features/purchases/labels";
import { parseQty } from "@/features/purchases/parse-qty";
import { CIRCLE_NAME_MAX } from "@/server/circle-rules";
import { IMPORT_ITEMS_MAX } from "@/server/import-rules";
import { ITEM_KINDS, ITEM_TITLE_MAX, PRICE_MAX, PRIORITIES, QTY_MAX } from "@/server/item-rules";
import { type ConfirmInput, confirmDraft, type Draft, loadDrafts } from "./api";
import { changesOf, findCircle, groupCircles, nameFrom, type PlaceDraft, placesFrom } from "./draft";
import { ImagePicker, type PickedImage } from "./image-picker";
import { clearShared } from "./shared";

type PlaceRow = { key: number; dayId: string; found: PlaceDraft["found"] } & SpaceValue;
type NewItem = ConfirmInput["items"][number];
/** 入力中の頒布物。id は、やり直しても同じ頒布物になるよう、行を足したときに決める。 */
type ItemRow = Pick<NewItem, "id" | "purchaseId" | "dayId" | "title" | "kind" | "priority"> & { price: string; qty: string };

const NEW = "new";
const ALL_DAYS = "all";
const toRows = (places: PlaceDraft[]): PlaceRow[] => places.map((place, key) => ({ key, pick: null, ...place }));

/** 読み取った下書きを確かめて直す画面。押すまで、サークルや頒布物には何も書かない。 */
export function DraftForm({
  loaded: { event, exhibits, purchases },
  draft,
  images,
  setImages,
  reload,
  redo,
  discard,
}: {
  loaded: LoadedEvent;
  draft: Draft;
  images: PickedImage[];
  setImages: (update: (images: PickedImage[]) => PickedImage[]) => void;
  /** いまの登録を読み直す。 */
  reload: () => void;
  /** 貼り付けの画面に戻って、入れ直す。 */
  redo: () => void;
  /** 失敗したときだけ、画面に出す文を返す。 */
  discard: () => Promise<string | undefined>;
}) {
  const { post, parsed } = draft;
  const circles = groupCircles(exhibits);
  const selectedDay = useSelectedDay(event);
  const [newId] = useState(() => crypto.randomUUID());
  const [matchedId] = useState(() => findCircle(circles, post)?.id);
  const [target, setTarget] = useState(matchedId ?? NEW);
  const circle = circles.find(({ id }) => id === target);

  const [name, setName] = useState(() => nameFrom(post.authorName));
  const [authorName, setAuthorName] = useState(name);
  const [xHandle, setXHandle] = useState(post.xHandle);
  const [rows, setRows] = useState(() => toRows(placesFrom(parsed, event.days, selectedDay?.id, circle)));
  const [edited, setEdited] = useState(false);
  const [items, setItems] = useState<ItemRow[]>([]);
  const [prices, setPrices] = useState<Record<string, string>>({});
  const [menuDay, setMenuDay] = useState(ALL_DAYS);
  const savedMode = useSpaceMode();
  const pickable = canPick(event.template);
  const spaceMode = pickable ? savedMode : "text";

  const [error, setError] = useState("");
  const [progress, setProgress] = useState("");
  const [alreadyId, setAlreadyId] = useState("");
  /** 確定できたあとに残るのは、画像を送ることだけ。 */
  const [confirmed, setConfirmed] = useState<{ id: string; exhibits: { id: string; dayId: string }[] } | null>(null);
  /** 初めに送った内容。応答が届かずに直してから送り直したことに気づくため。 */
  const firstSent = useRef("");
  /** 画像と配置の組ごとの ID。送り直しても、同じ画像が2枚にならないようにする。 */
  const uploads = useRef(new Map<string, { id: string; done: boolean }>());
  const { sending, setSending, leave } = useSending();

  const knownIds = circle?.exhibits.map(({ id }) => id) ?? [];
  const knownItems = purchases.filter(({ item }) => knownIds.includes(item.exhibitId));
  const usedDayIds = [...rows.map(({ dayId }) => dayId), ...(circle?.exhibits.map(({ dayId }) => dayId) ?? [])];
  const itemDays = event.days.filter(({ id }) => usedDayIds.includes(id));
  const rowDays = event.days.filter(({ id }) => rows.some(({ dayId }) => dayId === id));
  // 外した配置の日を選んだままにしない。
  const dayOfItem = ({ dayId }: ItemRow) => itemDays.find(({ id }) => id === dayId)?.id ?? itemDays[0]?.id ?? "";
  const shownMenuDay = rowDays.some(({ id }) => id === menuDay) ? menuDay : ALL_DAYS;
  const knownAuthor = circle?.authors.some((author) => author.xHandle.toLowerCase() === post.xHandle.toLowerCase());
  const addsAuthor = circle !== undefined && post.xHandle !== "" && !knownAuthor;

  const changeTarget = (next: string) => {
    setTarget(next);
    setPrices({});
    // 直したものは消さない。
    if (!edited) {
      const nextCircle = circles.find(({ id }) => id === next);
      setRows(toRows(placesFrom(parsed, event.days, selectedDay?.id, nextCircle)));
    }
  };
  const changeRow = (key: number, change: Partial<PlaceRow>) => {
    setEdited(true);
    setRows(rows.map((row) => (row.key === key ? { ...row, ...change } : row)));
  };
  const changeItem = (id: string, change: Partial<ItemRow>) =>
    setItems(items.map((item) => (item.id === id ? { ...item, ...change } : item)));
  const addItem = () =>
    setItems([
      ...items,
      {
        id: crypto.randomUUID(),
        purchaseId: crypto.randomUUID(),
        dayId: items.at(-1)?.dayId ?? rows[0].dayId,
        title: "",
        kind: "new",
        price: "",
        qty: "1",
        priority: "want",
      },
    ]);

  /** 価格を直した頒布物。読めない金額は after が undefined になる。 */
  const changedPrices = knownItems.flatMap(({ item }) => {
    const typed = prices[item.id];
    const after = typed === undefined ? item.price : parseYen(typed);
    return after === item.price ? [] : [{ item, after }];
  });

  const readInput = (): ConfirmInput | string => {
    if (!circle && !name.trim()) return "サークル名を入力してください";
    const handle = parseXHandle(xHandle);
    if (!circle && handle === undefined) return "X ID は、英数字と _ の15文字までか、プロフィールの URL で入力してください";
    if (rows.some(({ dayId }) => !dayId)) return "配置の開催日を選んでください";
    if (new Set(rows.map(({ dayId }) => dayId)).size < rows.length) {
      return "同じ開催日の配置が2つあります。開催日を直すか、使わないほうを外してください";
    }
    if (spaceMode === "pick" && rows.some((row) => isHalfPicked(row, event.template))) {
      return "スペース番号を読み取れません。ホール・ブロック・番号・a/b をすべて入れるか、未定なら空にしてください";
    }
    const newItems: ConfirmInput["items"] = [];
    for (const item of items) {
      if (!item.title.trim()) return "頒布物のタイトルを入力してください。使わない欄は外してください";
      const price = parseYen(item.price);
      if (price === undefined || (price ?? 0) > PRICE_MAX) {
        return `「${item.title}」の価格は、${formatYen(PRICE_MAX)}までの数字で入力してください`;
      }
      const qty = parseQty(item.qty);
      if (qty === undefined) return `「${item.title}」の数量は、1から${QTY_MAX}までの数字で入力してください`;
      newItems.push({ ...item, dayId: dayOfItem(item), price, qty });
    }
    const newPrices: ConfirmInput["prices"] = [];
    for (const { item, after } of changedPrices) {
      if (after === undefined || (after ?? 0) > PRICE_MAX) {
        return `「${item.title}」の価格は、${formatYen(PRICE_MAX)}までの数字で入力してください`;
      }
      newPrices.push({ itemId: item.id, version: item.version, price: after });
    }
    const newAuthor = authorName.trim() || handle ? { name: authorName, xHandle: handle ?? "" } : null;
    return {
      circle: circle
        ? {
            kind: "existing",
            id: circle.id,
            version: circle.version,
            author: addsAuthor ? { name: nameFrom(post.authorName), xHandle: post.xHandle } : null,
          }
        : { kind: "new", id: newId, name, author: newAuthor },
      places: rows.map(({ dayId, spaceRaw }) => ({ dayId, spaceRaw })),
      items: newItems,
      prices: newPrices,
    };
  };

  /** お品書きを送る。失敗したときだけ、画面に出す文を返す。 */
  const sendImages = async (saved: NonNullable<typeof confirmed>): Promise<string | undefined> => {
    const dayIds = shownMenuDay === ALL_DAYS ? rowDays.map(({ id }) => id) : [shownMenuDay];
    const targets = saved.exhibits.filter(({ dayId }) => dayIds.includes(dayId));
    const jobs = targets.flatMap((exhibit) => images.map((image) => ({ exhibit, image })));
    const failed: string[] = [];
    // 選んだ順に並ぶよう、1枚ずつ送る。
    for (const [index, { exhibit, image }] of jobs.entries()) {
      const key = `${image.id}/${exhibit.id}`;
      const upload = uploads.current.get(key) ?? { id: crypto.randomUUID(), done: false };
      uploads.current.set(key, upload);
      if (upload.done) continue;
      setProgress(`画像を送っています…(${index + 1}/${jobs.length})`);
      const sent = await uploadImage(event.id, { id: upload.id, kind: "menu", targetId: exhibit.id }, image.file);
      if (sent.result === "saved") upload.done = true;
      else failed.push(sent.error);
    }
    setProgress("");
    if (failed.length === 0) return undefined;
    return `サークルは登録しました。画像を${failed.length}枚送れませんでした。${failed[0]}(もう一度「登録する」を押すと、残りの画像だけを送り直します)`;
  };

  const save = async (submit: FormEvent<HTMLFormElement>) => {
    submit.preventDefault();
    setError("");
    setAlreadyId("");
    let saved = confirmed;
    if (!saved) {
      const input = readInput();
      if (typeof input === "string") {
        setError(input);
        return;
      }
      setSending(true);
      const content = JSON.stringify(input);
      firstSent.current ||= content;
      const result = await confirmDraft(event.id, draft.id, input);
      if ("error" in result) {
        setSending(false);
        setError(result.error);
        // 断られたときは何も保存されていないので、次に送るものが初めの内容になる。
        if (result.status !== undefined && result.status < 500) firstSent.current = "";
        if (result.status === 409) reload();
        return;
      }
      discardLoaded(loadDrafts, loadCircle);
      if (result.already && firstSent.current !== content) {
        setSending(false);
        setAlreadyId(result.id);
        return;
      }
      saved = result;
      setConfirmed(result);
    }
    setSending(true);
    const imageError = await sendImages(saved);
    if (imageError) {
      setSending(false);
      setError(imageError);
      return;
    }
    await clearShared().catch(() => {});
    discardLoaded(loadCircles, loadCircle);
    leave(`/events/${event.id}/circles/${saved.id}`);
  };

  const remove = async () => {
    setSending(true);
    const failure = await discard();
    setSending(false);
    if (failure) setError(failure);
  };

  const changes =
    circle &&
    changesOf({
      event,
      circle,
      places: rows,
      author: addsAuthor ? `@${post.xHandle}` : undefined,
      prices: changedPrices.flatMap(({ item, after }) =>
        after === undefined ? [] : [{ title: item.title, before: item.price, after }],
      ),
      newTitles: items.map(({ title }) => title.trim()).filter(Boolean),
      imageCount: images.length,
    });
  // 確定したあとは、画像のほかは直しても保存されないので、直せないようにする。
  const locked = sending || confirmed !== null;

  return (
    <form method="post" onSubmit={save} className="flex flex-col gap-5">
      {parsed.warnings.map((warning) => (
        <Alert key={warning} className="border-destructive">
          <AlertDescription className="text-foreground">{warning}。前回のお品書きでないか確かめてください</AlertDescription>
        </Alert>
      ))}
      {post.truncated && (
        <Alert className="border-destructive">
          <AlertDescription className="text-foreground">
            本文が途中で切れています。場所や開催日が続きに書かれていることがあるので、X で全文をコピーして貼り付けてください
          </AlertDescription>
          <Button variant="link" size="inline" disabled={locked} onClick={redo} className="justify-self-start">
            全文を貼り付ける
          </Button>
        </Alert>
      )}
      {(post.text || post.authorName) && (
        <Card className="gap-1 px-4">
          <h2 className="font-bold break-words">
            {post.authorName || "ポスト"} {post.xHandle && <span className="text-sm font-normal">@{post.xHandle}</span>}
          </h2>
          <p className="max-h-60 overflow-y-auto text-sm break-words whitespace-pre-wrap">{post.text || "本文なし"}</p>
          {draft.url && (
            <a href={draft.url} target="_blank" rel="noreferrer" className="min-h-11 content-center self-start font-bold text-primary">
              X で開く
            </a>
          )}
        </Card>
      )}

      <fieldset disabled={locked} className="contents">
        <SelectField
          label="登録先"
          value={circle ? target : NEW}
          onChange={(change) => changeTarget(change.target.value)}
          disabled={locked}
          hint={matchedId && circle?.id === matchedId ? "投稿者と同じサークルが登録済みです" : undefined}
        >
          <NativeSelectOption value={NEW}>新しいサークル</NativeSelectOption>
          {circles.map((known) => (
            <NativeSelectOption key={known.id} value={known.id}>
              {known.name}
            </NativeSelectOption>
          ))}
        </SelectField>
        {!circle && (
          <>
            <TextField
              label="サークル名"
              value={name}
              onChange={(change) => setName(change.target.value)}
              maxLength={CIRCLE_NAME_MAX}
              hint={post.authorName ? "投稿者の名前を入れてあります。サークル名に直してください" : undefined}
              required
            />
            <div className="grid grid-cols-2 gap-3">
              <TextField
                label="著者名"
                value={authorName}
                onChange={(change) => setAuthorName(change.target.value)}
                maxLength={CIRCLE_NAME_MAX}
              />
              <TextField
                label="X ID"
                value={xHandle}
                onChange={(change) => setXHandle(change.target.value)}
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
              />
            </div>
          </>
        )}

        <FieldSet className="gap-3">
          <FieldLegend>配置</FieldLegend>
          {pickable && <SpaceModeSwitch mode={spaceMode} />}
          {rows.map((row) => {
            const known = circle?.exhibits.find(({ dayId }) => dayId === row.dayId);
            return (
              <Card key={row.key} className="gap-3 px-4">
                <ReadResult found={row.found} hasText={post.text !== ""} />
                {event.days.length === 1 && <p className="text-sm">開催日: {formatDate(event.days[0].date)}</p>}
                {event.days.length > 1 && (
                  <SelectField
                    label="開催日"
                    value={row.dayId}
                    onChange={(change) => changeRow(row.key, { dayId: change.target.value })}
                    required
                  >
                    <NativeSelectOption value="" disabled>
                      選んでください
                    </NativeSelectOption>
                    {event.days.map((day) => (
                      <NativeSelectOption key={day.id} value={day.id}>
                        {day.label} {formatDate(day.date)}
                      </NativeSelectOption>
                    ))}
                  </SelectField>
                )}
                <SpaceInput
                  template={event.template}
                  mode={spaceMode}
                  value={row}
                  onChange={({ spaceRaw, pick }) => changeRow(row.key, { spaceRaw, pick })}
                />
                {known && (
                  <p className="text-sm">
                    いまの登録: {known.spaceRaw || "スペース未定"}
                    {!row.spaceRaw.trim() && known.spaceRaw && "(空のままなら変えません)"}
                  </p>
                )}
                {rows.length > 1 && (
                  <Button
                    variant="link"
                    size="inline"
                    onClick={() => {
                      setEdited(true);
                      setRows(rows.filter(({ key }) => key !== row.key));
                    }}
                    className="self-end text-destructive"
                  >
                    この配置を外す
                  </Button>
                )}
              </Card>
            );
          })}
          {rows.length < event.days.length && (
            <Button
              variant="outline"
              onClick={() => {
                const unused = event.days.find((day) => rows.every((row) => row.dayId !== day.id));
                setEdited(true);
                setRows([
                  ...rows,
                  { key: Math.max(...rows.map(({ key }) => key)) + 1, dayId: unused?.id ?? "", spaceRaw: "", pick: null, found: null },
                ]);
              }}
            >
              別の日の配置を追加
            </Button>
          )}
        </FieldSet>
      </fieldset>

      <ImagePicker images={images} onChange={setImages} disabled={sending} />
      {images.length > 0 && rowDays.length > 1 && (
        <SelectField
          label="画像を付ける開催日"
          value={shownMenuDay}
          onChange={(change) => setMenuDay(change.target.value)}
          disabled={locked}
        >
          <NativeSelectOption value={ALL_DAYS}>上の配置すべて</NativeSelectOption>
          {rowDays.map(({ id, label }) => (
            <NativeSelectOption key={id} value={id}>
              {label}
            </NativeSelectOption>
          ))}
        </SelectField>
      )}

      <fieldset disabled={locked} className="contents">
        <FieldSet className="gap-3">
          <FieldLegend>頒布物</FieldLegend>
          <p className="text-sm">買うものを、画像や本文を見ながら入れてください。後からでも足せます。</p>
          {knownItems.map(({ item }) => {
            const day = event.days.find(({ id }) => circle?.exhibits.find((known) => known.id === item.exhibitId)?.dayId === id);
            const change = changedPrices.find((changed) => changed.item.id === item.id);
            return (
              <Card key={item.id} className="gap-3 px-4">
                <p className="font-bold break-words">
                  {item.title}
                  <span className="text-sm font-normal">
                    {" "}
                    登録済み・{KIND_LABELS[item.kind]}
                    {event.days.length > 1 && day && `・${day.label}`}
                  </span>
                </p>
                <TextField
                  label="価格(1つ)"
                  value={prices[item.id] ?? item.price?.toString() ?? ""}
                  onChange={(input) => setPrices({ ...prices, [item.id]: input.target.value })}
                  inputMode="numeric"
                  hint={change && change.after !== undefined ? `${formatYen(item.price)} → ${formatYen(change.after)}` : undefined}
                />
              </Card>
            );
          })}
          {items.map((item) => (
            <Card key={item.id} className="gap-3 px-4">
              {itemDays.length > 1 && (
                <SelectField
                  label="開催日"
                  value={dayOfItem(item)}
                  onChange={(change) => changeItem(item.id, { dayId: change.target.value })}
                >
                  {itemDays.map(({ id, label }) => (
                    <NativeSelectOption key={id} value={id}>
                      {label}
                    </NativeSelectOption>
                  ))}
                </SelectField>
              )}
              <TextField
                label="タイトル"
                value={item.title}
                onChange={(change) => changeItem(item.id, { title: change.target.value })}
                maxLength={ITEM_TITLE_MAX}
              />
              <div className="grid grid-cols-2 gap-3">
                <SelectField
                  label="種別"
                  value={item.kind}
                  onChange={(change) => changeItem(item.id, { kind: change.target.value as ItemRow["kind"] })}
                >
                  {ITEM_KINDS.map((kind) => (
                    <NativeSelectOption key={kind} value={kind}>
                      {KIND_LABELS[kind]}
                    </NativeSelectOption>
                  ))}
                </SelectField>
                <TextField
                  label="価格(1つ)"
                  value={item.price}
                  onChange={(change) => changeItem(item.id, { price: change.target.value })}
                  inputMode="numeric"
                />
                <TextField
                  label="数量"
                  value={item.qty}
                  onChange={(change) => changeItem(item.id, { qty: change.target.value })}
                  inputMode="numeric"
                />
                <SelectField
                  label="優先度"
                  value={item.priority}
                  onChange={(change) => changeItem(item.id, { priority: change.target.value as ItemRow["priority"] })}
                >
                  {PRIORITIES.map((priority) => (
                    <NativeSelectOption key={priority} value={priority}>
                      {PRIORITY_LABELS[priority]}
                    </NativeSelectOption>
                  ))}
                </SelectField>
              </div>
              <Button
                variant="link"
                size="inline"
                onClick={() => setItems(items.filter(({ id }) => id !== item.id))}
                className="self-end text-destructive"
              >
                この頒布物を外す
              </Button>
            </Card>
          ))}
          {items.length < IMPORT_ITEMS_MAX && (
            <Button variant="outline" onClick={addItem}>
              頒布物を追加
            </Button>
          )}
        </FieldSet>
      </fieldset>

      {changes && !confirmed && (
        <Card className="gap-1 px-4">
          <h2 className="font-bold">いまの登録から変わるところ</h2>
          {changes.length === 0 ? (
            <p>ありません</p>
          ) : (
            <ul className="list-disc pl-5">
              {changes.map((change, index) => (
                <li key={index} className="break-words">
                  {change}
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}
      <FieldError>{error}</FieldError>
      {alreadyId && (
        <AlreadyCreated href={`/events/${event.id}/circles/${alreadyId}`} linkText="登録済みのサークルを開く">
          前の送信で、この下書きは登録済みです。その後に直した内容と画像は保存していません。登録済みのサークルを編集してください。
        </AlreadyCreated>
      )}
      <SubmitButton disabled={sending || alreadyId !== ""}>
        {progress || (sending ? "登録しています…" : "登録する")}
      </SubmitButton>
      {!confirmed && !alreadyId && (
        <>
          <Button variant="outline" disabled={sending} onClick={redo}>
            貼り付けからやり直す
          </Button>
          <DeleteButton
            title="この下書きを削除しますか?"
            description="サークルや頒布物は変わりません。"
            disabled={sending}
            onDelete={remove}
          >
            下書きを削除
          </DeleteButton>
        </>
      )}
    </form>
  );
}

/** 読み取った場所が確かかどうか。要確認なら理由を添える。 */
function ReadResult({ found, hasText }: { found: PlaceDraft["found"]; hasText: boolean }) {
  if (!found) {
    return hasText ? <p className="text-sm">場所を読み取れませんでした。本文を見ながら入れてください</p> : null;
  }
  const from = found.from === "authorName" && "(投稿者の表示名から)";
  if (found.reasons.length === 0) return <p className="text-sm font-bold">確定{from}</p>;
  return (
    <p className="rounded-lg border border-destructive px-3 py-2 text-sm">
      <span className="font-bold text-destructive">要確認{from}: </span>
      {found.reasons.join("、")}
    </p>
  );
}
