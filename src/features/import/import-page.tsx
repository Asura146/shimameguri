"use client";

import { useParams, useRouter } from "next/navigation";
import { type FormEvent, useEffect, useState } from "react";
import { DeleteButton } from "@/components/delete-button";
import { SubmitButton, TextareaField, TextField } from "@/components/form-parts";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { FieldError } from "@/components/ui/field";
import { type LoadedEvent, loadCircles } from "@/features/circles/api";
import { LoadStatus, StaleNotice } from "@/features/events/load-status";
import { discardLoaded, useLoad } from "@/features/events/use-load";
import { POST_TEXT_MAX, POST_URL_MAX } from "@/server/import-rules";
import { createDraft, deleteDraft, type Draft, loadDrafts, readDraft } from "./api";
import { DraftForm } from "./draft-form";
import { ImagePicker, type PickedImage, pickImages } from "./image-picker";
import { clearShared, readShared } from "./shared";

// key に bfcacheId を使う理由は、イベントの編集画面(event-editor.tsx)と同じ。

export function ImportPage() {
  const { eventId } = useParams<{ eventId: string }>();
  return <Import key={useRouter().bfcacheId} eventId={eventId} />;
}

function Import({ eventId }: { eventId: string }) {
  const { state, retry } = useLoad(loadCircles, eventId);
  if (state.status !== "ready") return <LoadStatus status={state.status} retry={retry} />;
  return (
    <>
      {state.stale && <StaleNotice retry={retry} />}
      <Steps loaded={state.data} reload={retry} />
    </>
  );
}

/** 貼り付けと確認。確認から戻っても、貼り付けたものと画像が残るよう、ここに持つ。 */
function Steps({ loaded, reload }: { loaded: LoadedEvent; reload: () => void }) {
  const eventId = loaded.event.id;
  const [draft, setDraft] = useState<Draft | null>(null);
  const [url, setUrl] = useState("");
  const [text, setText] = useState("");
  const [images, setImages] = useState<PickedImage[]>([]);
  const [shared, setShared] = useState(false);
  // 応答が届かずにやり直しても、同じ内容なら同じ下書きになるようにする。
  const [sent, setSent] = useState({ id: "", key: "" });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let stopped = false;
    readShared()
      .then((received) => {
        if (stopped || !received) return;
        setUrl(received.url);
        setText(received.text);
        setImages(pickImages(received.images));
        setShared(true);
      })
      .catch(() => {});
    return () => {
      stopped = true;
    };
  }, []);

  const clear = () => {
    setUrl("");
    setText("");
    setImages([]);
    setShared(false);
    setError("");
    void clearShared().catch(() => {});
  };

  const read = async (submit: FormEvent<HTMLFormElement>) => {
    submit.preventDefault();
    if (!url.trim() && !text.trim() && images.length === 0) {
      setError("ポストのURL・本文・画像のどれかを入れてください");
      return;
    }
    setError("");
    setBusy(true);
    const key = JSON.stringify([url, text]);
    const id = sent.key === key ? sent.id : crypto.randomUUID();
    setSent({ id, key });
    const result = await createDraft(eventId, { id, url, text });
    setBusy(false);
    if ("error" in result) {
      setError(result.error);
      return;
    }
    setDraft(result);
    window.scrollTo(0, 0);
  };

  const resume = async (id: string) => {
    setError("");
    setBusy(true);
    const result = await readDraft(eventId, id);
    setBusy(false);
    if ("error" in result) {
      setError(result.error);
      return;
    }
    // 前の下書きの続きなので、いま選んでいる画像は混ぜない。
    setImages([]);
    setDraft(result);
    window.scrollTo(0, 0);
  };

  /** 貼り付けの画面に戻る。戻って直すと新しい下書きになるので、この下書きは消す。 */
  const discard = async (keep: boolean) => {
    if (!draft) return;
    const failure = await deleteDraft(eventId, draft.id);
    discardLoaded(loadDrafts);
    if (failure && !keep) return failure;
    setSent({ id: "", key: "" });
    if (keep) {
      setUrl(draft.url);
      setText(draft.post.truncated ? "" : draft.post.text);
    } else clear();
    setDraft(null);
    window.scrollTo(0, 0);
  };

  if (draft) {
    return (
      <DraftForm
        key={draft.id}
        loaded={loaded}
        draft={draft}
        images={images}
        setImages={setImages}
        reload={reload}
        redo={() => void discard(true)}
        discard={() => discard(false)}
      />
    );
  }

  return (
    <>
      <form method="post" onSubmit={read} className="flex flex-col gap-5">
        {shared && (
          <Alert className="flex items-center justify-between gap-4 py-1">
            <AlertDescription className="text-foreground">共有されたものを入れました</AlertDescription>
            <Button variant="link" size="inline" onClick={clear}>
              消す
            </Button>
          </Alert>
        )}
        <TextField
          label="ポストのURL"
          value={url}
          onChange={(change) => setUrl(change.target.value)}
          maxLength={POST_URL_MAX}
          inputMode="url"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          placeholder="https://x.com/…/status/…"
          hint="本文と投稿者を X から読みます。画像は読めないので、下で選んでください"
        />
        <TextareaField
          label="ポストの本文"
          value={text}
          onChange={(change) => setText(change.target.value)}
          maxLength={POST_TEXT_MAX}
          rows={5}
          hint="URL から読めないときや、途中で切れるときに貼り付けます"
        />
        <ImagePicker images={images} onChange={setImages} disabled={busy} />
        <FieldError>{error}</FieldError>
        <SubmitButton disabled={busy}>{busy ? "読み取っています…" : "読み取る"}</SubmitButton>
        <p className="text-sm">読み取った内容は、次の画面で確かめるまで保存されません。</p>
      </form>
      <Drafts eventId={eventId} disabled={busy} open={resume} />
    </>
  );
}

/** 読み取ったまま、確定していない下書き。 */
function Drafts({ eventId, disabled, open }: { eventId: string; disabled: boolean; open: (id: string) => void }) {
  const { state } = useLoad(loadDrafts, eventId);
  const [error, setError] = useState("");
  if (state.status !== "ready" || state.data.length === 0) return null;

  const remove = async (id: string) => {
    const failure = await deleteDraft(eventId, id);
    setError(failure ?? "");
    if (!failure) discardLoaded(loadDrafts);
  };
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-xl font-bold">確認していない下書き</h2>
      <p className="text-sm">画像は残っていないので、選び直してください。</p>
      <FieldError>{error}</FieldError>
      <ul className="flex flex-col gap-3">
        {state.data.map(({ id, authorName, text }) => (
          <li key={id}>
            <Card className="gap-2 px-4">
              {authorName && <span className="font-bold break-words">{authorName}</span>}
              <p className="line-clamp-2 text-sm break-words">{text || "本文なし"}</p>
              <div className="grid grid-cols-2 gap-3">
                <Button variant="outline" disabled={disabled} onClick={() => open(id)}>
                  確認する
                </Button>
                <DeleteButton
                  title="この下書きを削除しますか?"
                  description="サークルや頒布物は変わりません。"
                  disabled={disabled}
                  onDelete={() => remove(id)}
                >
                  削除
                </DeleteButton>
              </div>
            </Card>
          </li>
        ))}
      </ul>
    </section>
  );
}
