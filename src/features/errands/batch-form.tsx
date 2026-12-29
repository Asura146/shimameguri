"use client";

import { useParams, useRouter, useSearchParams } from "next/navigation";
import { type FormEvent, useState } from "react";
import { SubmitButton, TextField } from "@/components/form-parts";
import { Checkbox } from "@/components/ui/checkbox";
import { FieldError } from "@/components/ui/field";
import { Label } from "@/components/ui/label";
import { useSending } from "@/components/use-sending";
import { circleKey, loadCircle, loadCircles } from "@/features/circles/api";
import { SpaceText } from "@/features/circles/space-text";
import { formatDate } from "@/features/events/format";
import { LoadStatus } from "@/features/events/load-status";
import { discardLoaded, useLoad } from "@/features/events/use-load";
import { loadGroup } from "@/features/groups/api";
import { AmountText } from "@/features/purchases/amount-text";
import { plannedAmount } from "@/features/purchases/summary";
import { ERRANDS_AT_ONCE_MAX } from "@/server/errand-rules";
import { type ErrandTerms, loadCandidates, requestErrands } from "./api";
import { canRequest } from "./request-link";
import { AssigneeField, FallbackField, NoCandidates, readAmounts } from "./request-fields";

/** まとめて頼む画面に要るものを読む。候補は日によって変わるので、配置ごとに頼む。 */
async function loadBatch(key: string) {
  const [eventId, circleId, exhibitId] = key.split("/");
  const loaded = await loadCircle(circleKey(eventId, circleId));
  const exhibit = loaded?.circle.exhibits.find(({ id }) => id === exhibitId);
  const day = loaded?.event.days.find(({ id }) => id === exhibit?.dayId);
  if (!loaded || !exhibit || !day) return null;
  const { event, circle } = loaded;
  const purchases = loaded.purchases.filter((purchase) => purchase.item.exhibitId === exhibitId && canRequest(event, purchase));
  const candidates = purchases.length > 0 ? await loadCandidates(eventId, purchases[0].id) : [];
  return candidates && { event, circle, exhibit, date: day.date, purchases, candidates };
}
type Loaded = NonNullable<Awaited<ReturnType<typeof loadBatch>>>;

export function RequestErrands() {
  // key に bfcacheId を使う理由は、イベントの編集画面(event-editor.tsx)と同じ。
  return <Request key={useRouter().bfcacheId} />;
}

function Request() {
  const { eventId, circleId } = useParams<{ eventId: string; circleId: string }>();
  const exhibitId = useSearchParams().get("exhibit") ?? "";
  const { state, retry } = useLoad(loadBatch, `${eventId}/${circleId}/${exhibitId}`);
  if (state.status !== "ready") {
    return <LoadStatus status={state.status} retry={retry} target="配置" listHref={`/events/${eventId}/circles/${circleId}`} />;
  }
  return <BatchForm {...state.data} />;
}

/** 配置の頒布物から選んで、同じ人にまとめて頼む。頼んだあとは、1つずつのお使いになる。 */
function BatchForm(loaded: Loaded) {
  // 開いたときのまま持つ。理由はイベントの編集(event-form.tsx)と同じ。
  const [{ event, circle, exhibit, date, purchases, candidates }] = useState(loaded);
  // やり直しても同じ依頼になるよう、フォームごとに1回だけ決める。
  const [rows] = useState(() => purchases.map((purchase) => ({ purchase, errandId: crypto.randomUUID() })));
  const [skipped, setSkipped] = useState<ReadonlySet<string>>(new Set());
  const [error, setError] = useState("");
  const { sending, setSending, leave } = useSending();
  const chosen = rows.filter(({ purchase }) => !skipped.has(purchase.id));

  const toggle = (id: string, checked: boolean) =>
    setSkipped((previous) => {
      const next = new Set(previous);
      if (checked) next.delete(id);
      else next.add(id);
      return next;
    });

  const save = async (submit: FormEvent<HTMLFormElement>) => {
    submit.preventDefault();
    const form = new FormData(submit.currentTarget);
    const to = candidates.find(({ userId }) => userId === form.get("assigneeId"));
    if (!to) return setError("頼む相手を選んでください");
    if (chosen.length > ERRANDS_AT_ONCE_MAX) return setError(`一度に頼めるのは${ERRANDS_AT_ONCE_MAX}件までです`);
    const errands = [];
    for (const { purchase, errandId } of chosen) {
      const amounts = readAmounts(String(form.get(`qty-${purchase.id}`)), String(form.get(`maxPrice-${purchase.id}`)));
      if (typeof amounts === "string") return setError(`「${purchase.item.title}」の${amounts}`);
      errands.push({ id: errandId, purchaseId: purchase.id, ...amounts });
    }
    setError("");
    setSending(true);
    const result = await requestErrands(event.id, {
      groupId: to.groupId,
      assigneeId: to.userId,
      fallback: form.get("fallback") as ErrandTerms["fallback"],
      errands,
    });
    if ("error" in result) {
      setSending(false);
      setError(result.error);
      return;
    }
    discardLoaded(loadCircles, loadCircle, loadGroup, loadBatch);
    leave(`/events/${event.id}/errands?tab=requested`);
  };

  return (
    <div className="flex flex-col gap-5">
      <div>
        <p className="text-sm">
          {formatDate(date)} <SpaceText {...exhibit} />
        </p>
        <p className="text-lg font-bold break-words">{circle.name}</p>
      </div>
      {event.inGroup && rows.length === 0 ? (
        <p>頼める頒布物がありません。もう頼んだか、未購入のものがありません。</p>
      ) : candidates.length === 0 ? (
        <NoCandidates event={event} date={date} />
      ) : (
        <form method="post" onSubmit={save} className="flex flex-col gap-5">
          <AssigneeField candidates={candidates} />
          <FallbackField />
          <ul aria-label="頼む頒布物" className="flex flex-col">
            {rows.map(({ purchase }) => {
              const { id, item, qty } = purchase;
              const checked = !skipped.has(id);
              return (
                <li key={id} className="flex flex-col gap-2 border-t py-3">
                  <Label className="min-h-11 items-center gap-3">
                    <Checkbox
                      aria-label={`${item.title}を頼む`}
                      checked={checked}
                      disabled={sending}
                      onCheckedChange={(next) => toggle(id, next)}
                    />
                    <span className="min-w-0">
                      <span className="block font-bold break-words">{item.title}</span>
                      <span className="block text-sm font-normal">
                        <AmountText purchase={purchase} />
                      </span>
                    </span>
                  </Label>
                  {/* 外しても入力した内容が消えないよう、隠すだけにする。 */}
                  <div className={checked ? "grid grid-cols-2 gap-3" : "hidden"}>
                    <TextField label="数量" name={`qty-${id}`} defaultValue={qty} inputMode="numeric" />
                    <TextField
                      label="上限(合計・円)"
                      name={`maxPrice-${id}`}
                      defaultValue={plannedAmount(purchase)?.toString()}
                      inputMode="numeric"
                      placeholder="なし"
                    />
                  </div>
                </li>
              );
            })}
          </ul>
          <p className="text-sm">
            通知はまだ無いので、頼んだことを相手に伝えてください。相手は1つずつ承諾か辞退をします。承諾されるまでは、自分でも買えます。
          </p>
          <FieldError>{error}</FieldError>
          <SubmitButton disabled={sending || chosen.length === 0}>{chosen.length}件のお使いを頼む</SubmitButton>
        </form>
      )}
    </div>
  );
}
