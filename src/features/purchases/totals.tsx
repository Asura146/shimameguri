"use client";

import { Card } from "@/components/ui/card";
import type { ListedExhibit } from "@/features/circles/api";
import type { Errand } from "@/features/errands/api";
import { errandsInDay, isAccepted } from "@/features/errands/in-day";
import type { EventDetail } from "@/features/events/api";
import { formatYen } from "@/features/events/format";
import { useSelectedDay } from "@/features/events/selected-day";
import { impulsesInDay } from "@/features/impulse/in-day";
import type { Impulse } from "@/features/impulse/api";
import type { Purchase } from "./api";
import { summarize } from "./summary";

/** 選んだ開催日(全日程ならイベント全体)の、予算・予定金額・支払済金額。 */
export function Totals({
  event,
  exhibits,
  purchases,
  impulses,
  errands,
}: {
  event: EventDetail;
  exhibits: ListedExhibit[];
  purchases: Purchase[];
  impulses: Impulse[];
  errands: Errand[];
}) {
  const day = useSelectedDay(event);
  const exhibitIds = new Set(exhibits.filter(({ dayId }) => !day || dayId === day.id).map(({ id }) => id));
  const total = summarize(
    purchases.filter(({ item }) => exhibitIds.has(item.exhibitId)),
    impulsesInDay(impulses, event.days, day),
  );
  // 立替は後で返してもらうお金なので、自分の予定・支払済・予算とは分けて出す。
  const accepted = errandsInDay(errands, event.days, day).filter(isAccepted);
  const advance = summarize(accepted);
  // 1日だけのイベントでは、どちらか決めてあるほうの予算を出す。
  const budget = !day ? event.budget : event.days.length === 1 ? (day.budget ?? event.budget) : day.budget;
  return (
    <Card role="region" aria-label={`${day && event.days.length > 1 ? day.label : "イベント全体"}の集計`} className="px-4">
      <dl className="grid grid-cols-2 gap-x-4 gap-y-1">
        <div>
          <dt className="text-sm">予定金額</dt>
          <dd className="text-xl font-bold">{formatYen(total.planned)}</dd>
          {total.unpriced > 0 && <dd className="text-sm">ほか価格未入力 {total.unpriced}件</dd>}
        </div>
        <div>
          <dt className="text-sm">支払済</dt>
          <dd className="text-xl font-bold">{formatYen(total.paid)}</dd>
          {total.unknownPaid > 0 && <dd className="text-sm">ほか支払額未入力 {total.unknownPaid}件</dd>}
        </div>
        {total.impulse > 0 && (
          <div className="col-span-2 flex gap-2 text-sm">
            <dt>うち突発購入</dt>
            <dd className="font-bold">{formatYen(total.impulse)}</dd>
          </div>
        )}
        {budget !== null && (
          <div className="col-span-2 mt-1 flex gap-2 text-sm">
            <dt>予算</dt>
            <dd className="font-bold">{formatYen(budget)}</dd>
          </div>
        )}
        {accepted.length > 0 && (
          <div className="col-span-2 mt-1 border-t pt-2 text-sm">
            <dt>立替(頼まれたお使い {accepted.length}件)</dt>
            <dd className="font-bold">
              予定 {formatYen(advance.planned)}・支払済 {formatYen(advance.paid)}
            </dd>
            {advance.unpriced > 0 && <dd>ほか価格未入力 {advance.unpriced}件</dd>}
            {advance.unknownPaid > 0 && <dd>ほか支払額未入力 {advance.unknownPaid}件</dd>}
          </div>
        )}
      </dl>
    </Card>
  );
}
