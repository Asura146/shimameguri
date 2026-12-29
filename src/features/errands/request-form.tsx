"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import { BackLink } from "@/components/back-link";
import { DeleteButton } from "@/components/delete-button";
import { SelectField, SubmitButton, TextField } from "@/components/form-parts";
import { buttonVariants } from "@/components/ui/button";
import { FieldError } from "@/components/ui/field";
import { NativeSelectOption } from "@/components/ui/native-select";
import { useSending } from "@/components/use-sending";
import { loadCircle, loadCircles } from "@/features/circles/api";
import { SpaceText } from "@/features/circles/space-text";
import { formatDate, formatYen, parseYen } from "@/features/events/format";
import { LoadStatus } from "@/features/events/load-status";
import { discardLoaded, useLoad } from "@/features/events/use-load";
import { loadGroup } from "@/features/groups/api";
import { AmountText } from "@/features/purchases/amount-text";
import { statusText } from "@/features/purchases/labels";
import { parseQty } from "@/features/purchases/parse-qty";
import { plannedAmount } from "@/features/purchases/summary";
import { ERRAND_FALLBACKS } from "@/server/errand-rules";
import { BUDGET_MAX } from "@/server/event-rules";
import { QTY_MAX } from "@/server/item-rules";
import { cancelErrand, changeErrand, type ErrandTerms, loadCandidates, requestErrand } from "./api";
import { FALLBACK_LABELS, REASON_LABELS } from "./labels";
import { errandText } from "./request-link";

const useRequestParams = () => useParams<{ eventId: string; purchaseId: string }>();

export function ErrandsBackLink() {
  const { eventId } = useRequestParams();
  return <BackLink href={`/events/${eventId}/errands?tab=requested`}>お使い</BackLink>;
}

/** 頼む画面に要るものをまとめて読む。イベントか購入が見つからなければ null。 */
async function loadRequest(key: string) {
  const [eventId, purchaseId] = key.split("/");
  const [loaded, candidates] = await Promise.all([loadCircles(eventId), loadCandidates(eventId, purchaseId)]);
  const purchase = loaded?.purchases.find(({ id }) => id === purchaseId);
  const exhibit = loaded?.exhibits.find(({ id }) => id === purchase?.item.exhibitId);
  return loaded && candidates && purchase && exhibit ? { event: loaded.event, purchase, exhibit, candidates } : null;
}
type Loaded = NonNullable<Awaited<ReturnType<typeof loadRequest>>>;

export function RequestErrand() {
  // key に bfcacheId を使う理由は、イベントの編集画面(event-editor.tsx)と同じ。
  return <Request key={useRouter().bfcacheId} />;
}

function Request() {
  const { eventId, purchaseId } = useRequestParams();
  const { state, retry } = useLoad(loadRequest, `${eventId}/${purchaseId}`);
  if (state.status !== "ready") {
    return <LoadStatus status={state.status} retry={retry} target="頒布物" listHref={`/events/${eventId}/purchases`} />;
  }
  return <RequestForm {...state.data} />;
}

/** お使いを頼む。返事待ちか承諾済みなら、内容の変更と取り消しになる。 */
function RequestForm(loaded: Loaded) {
  // 開いたときのまま持つ。理由はイベントの編集(event-form.tsx)と同じ。
  const [{ event, purchase, exhibit, candidates }] = useState(loaded);
  // やり直しても同じ依頼になるよう、フォームごとに1回だけ決める。
  const [newId] = useState(() => crypto.randomUUID());
  const [error, setError] = useState("");
  const { sending, setSending, leave } = useSending();
  const { item } = purchase;
  const current = purchase.errand?.requestStatus === "declined" ? null : purchase.errand;
  const isDone = current ? current.requestStatus === "accepted" && purchase.status === "bought" : purchase.status !== "planned";

  const readTerms = (form: FormData): ErrandTerms | string => {
    const qty = parseQty(String(form.get("qty")));
    if (qty === undefined) return `数量は、1から${QTY_MAX}までの数字で入力してください`;
    const maxPrice = parseYen(String(form.get("maxPrice")));
    if (maxPrice === undefined) return `上限は、${formatYen(BUDGET_MAX)}までの数字で入力してください`;
    return { qty, maxPrice, fallback: form.get("fallback") as ErrandTerms["fallback"] };
  };

  const finish = () => {
    discardLoaded(loadCircles, loadCircle, loadGroup, loadRequest);
    leave(`/events/${event.id}/errands?tab=requested`);
  };

  const save = async (submit: FormEvent<HTMLFormElement>) => {
    submit.preventDefault();
    const form = new FormData(submit.currentTarget);
    const terms = readTerms(form);
    if (typeof terms === "string") {
      setError(terms);
      return;
    }
    const to = candidates.find(({ userId }) => userId === form.get("assigneeId"));
    if (!current && !to) {
      setError("頼む相手を選んでください");
      return;
    }
    setError("");
    setSending(true);
    const result = current
      ? await changeErrand(event.id, current.id, { ...terms, version: current.version })
      : await requestErrand(event.id, { ...terms, id: newId, purchaseId: purchase.id, groupId: to!.groupId, assigneeId: to!.userId });
    if ("error" in result) {
      setSending(false);
      setError(result.error);
    } else finish();
  };

  const cancel = async (id: string) => {
    setError("");
    setSending(true);
    const failure = await cancelErrand(event.id, id);
    if (failure) {
      setSending(false);
      setError(failure);
    } else finish();
  };

  return (
    <div className="flex flex-col gap-5">
      <div>
        <p className="text-sm break-words">
          {formatDate(exhibit.date)} <SpaceText {...exhibit} /> {exhibit.circle.name}
        </p>
        <p className="text-lg font-bold break-words">{item.title}</p>
        <p className="text-sm">
          <AmountText purchase={purchase} />
        </p>
        {current && <p className="font-bold break-words">{errandText(current)}</p>}
      </div>
      {isDone ? (
        <p>{current ? "購入済なので、変更も取り消しもできません。" : `${statusText(purchase)}なので、頼めません。`}</p>
      ) : !current && candidates.length === 0 ? (
        <>
          <p>
            {event.inGroup
              ? `${formatDate(exhibit.date)} に参加するメンバーがいません。`
              : "お使いは、グループのメンバーに頼めます。先に、このイベントをグループに共有してください。"}
          </p>
          <Link href="/" className={buttonVariants({ variant: "outline" })}>
            グループの一覧へ
          </Link>
        </>
      ) : (
        <form method="post" onSubmit={save} className="flex flex-col gap-5">
          {!current && (
            <SelectField label="頼む相手" name="assigneeId" hint="このサークルや近くに行く人から順に並べています">
              {candidates.map(({ userId, name, reason }) => (
                <NativeSelectOption key={userId} value={userId}>
                  {name}({REASON_LABELS[reason]})
                </NativeSelectOption>
              ))}
            </SelectField>
          )}
          <TextField label="数量" name="qty" defaultValue={purchase.qty} inputMode="numeric" required />
          <TextField
            label="上限の金額(合計)"
            name="maxPrice"
            defaultValue={(current ? current.maxPrice : plannedAmount(purchase))?.toString()}
            inputMode="numeric"
            hint="円。決めないなら空のまま"
          />
          <SelectField label="売り切れていたら" name="fallback" defaultValue={current?.fallback}>
            {ERRAND_FALLBACKS.map((fallback) => (
              <NativeSelectOption key={fallback} value={fallback}>
                {FALLBACK_LABELS[fallback]}
              </NativeSelectOption>
            ))}
          </SelectField>
          <p className="text-sm">
            {current?.requestStatus === "accepted"
              ? "内容を変えると返事待ちに戻り、もう一度承諾してもらうことになります。"
              : "通知はまだ無いので、頼んだことを相手に伝えてください。承諾されるまでは、自分でも買えます。"}
          </p>
          <FieldError>{error}</FieldError>
          <SubmitButton disabled={sending}>{current ? "変更する" : "お使いを頼む"}</SubmitButton>
          {current && (
            <DeleteButton
              title="このお使いを取り消しますか?"
              description={`${current.assignee.name}さんのリストから消えます。もう買っていたら、その記録は後から届きます。`}
              action="取り消す"
              disabled={sending}
              onDelete={() => void cancel(current.id)}
            >
              お使いを取り消す
            </DeleteButton>
          )}
        </form>
      )}
    </div>
  );
}
