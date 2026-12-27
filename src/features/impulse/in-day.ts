/**
 * 選んだ開催日の突発購入。day が null なら全日程。
 * 1日だけのイベントでは、日の無いもの(開催日を減らす前に記録したもの)も含める。
 */
export function impulsesInDay<T extends { dayId: string | null }>(
  impulses: T[],
  days: { id: string }[],
  day: { id: string } | null,
): T[] {
  if (!day) return impulses;
  return impulses.filter(({ dayId }) => dayId === day.id || (dayId === null && days.length === 1));
}
