"use client";

import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import type { EventDetail } from "./api";
import { formatDate } from "./format";
import { selectDay, useSelectedDay } from "./selected-day";

/** 「全日程」を表す値。開催日の id とは重ならない。 */
const ALL = "all";

/** 画面の上に置く、開催日の切り替え。1日だけのイベントでは出さない。 */
export function DaySwitch({ event }: { event: EventDetail }) {
  const selected = useSelectedDay(event);
  if (event.days.length === 1) return null;

  const options = [
    { id: ALL, label: "全日程", date: "" },
    ...event.days.map((day) => ({ id: day.id, label: day.label, date: formatDate(day.date) })),
  ];
  return (
    <ToggleGroup
      aria-label="表示する開催日"
      variant="outline"
      size="lg"
      value={[selected?.id ?? ALL]}
      onValueChange={([id]) => {
        // 選んである日をもう一度押すと空になる。そのときは変えない。
        if (id) selectDay(event.id, id === ALL ? null : id);
      }}
      className="sticky top-0 z-10 -mx-6 w-auto overflow-x-auto rounded-none bg-background px-6 py-2"
    >
      {options.map(({ id, label, date }) => (
        <ToggleGroupItem key={id} value={id} className="flex-1 flex-col gap-0">
          {label}
          {date && <span className="text-sm">{date}</span>}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}
