"use client";

import type { EventDetail } from "./api";
import { formatDate } from "./format";
import { selectDay, useSelectedDay } from "./selected-day";

/** 画面の上に置く、開催日の切り替え。1日だけのイベントでは出さない。 */
export function DaySwitch({ event }: { event: EventDetail }) {
  const selected = useSelectedDay(event);
  if (event.days.length === 1) return null;

  const options = [
    { id: null, label: "全日程", date: "" },
    ...event.days.map((day) => ({ id: day.id, label: day.label, date: formatDate(day.date) })),
  ];
  return (
    <div role="group" aria-label="表示する開催日" className="sticky top-0 z-10 -mx-6 flex gap-2 overflow-x-auto bg-background px-6 py-2">
      {options.map((option) => {
        const pressed = option.id === (selected?.id ?? null);
        return (
          <button
            key={option.id ?? "all"}
            type="button"
            aria-pressed={pressed}
            onClick={() => selectDay(event.id, option.id)}
            className={`flex min-h-14 flex-1 shrink-0 flex-col items-center justify-center rounded-xl px-3 font-bold whitespace-nowrap ${
              pressed ? "bg-accent text-white" : "border border-foreground/40 bg-white"
            }`}
          >
            {option.label}
            {option.date && <span className="text-sm">{option.date}</span>}
          </button>
        );
      })}
    </div>
  );
}
