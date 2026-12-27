/** 最終日が今日より前なら「終わった」とする。どちらも、今日に近いものから並べる。 */
export function groupEvents<T extends { dates: string[] }>(events: T[], today: string) {
  const first = (event: T) => event.dates[0] ?? "";
  const isPast = (event: T) => (event.dates.at(-1) ?? "") < today;
  const sorted = events.toSorted((a, b) => first(a).localeCompare(first(b)));
  return { upcoming: sorted.filter((event) => !isPast(event)), past: sorted.filter(isPast).reverse() };
}
