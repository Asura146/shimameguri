import type { ComponentProps } from "react";
import { SelectField } from "@/components/form-parts";
import { NativeSelectOption } from "@/components/ui/native-select";
import type { loadEvents } from "@/features/events/api";
import { formatDate } from "@/features/events/format";
import { groupEvents } from "@/features/events/group-events";

export type MyEvents = Awaited<ReturnType<typeof loadEvents>>;

/** グループに共有する自分のイベントを選ぶ欄。何も指定しなければ、次に開かれるものを選んでおく。 */
export function EventSelect({
  mine: { events, today },
  ...select
}: { mine: MyEvents } & Omit<ComponentProps<typeof SelectField>, "label" | "children">) {
  const { upcoming, past } = groupEvents(events, today);
  return (
    <SelectField label="共有するイベント" {...select}>
      {[...upcoming, ...past].map(({ id, name, dates }) => (
        <NativeSelectOption key={id} value={id}>
          {name}({dates.map(formatDate).join("、")})
        </NativeSelectOption>
      ))}
    </SelectField>
  );
}

/** 共有すると何が見えるか。選ぶ前に知らせる。 */
export function SharedNotice() {
  return (
    <p className="text-sm">
      グループの人が、サークル・頒布物・画像・会場マップ・購入状況・支払った金額を見られるようになります。予算・メモ・巡回順は見えません。
    </p>
  );
}
