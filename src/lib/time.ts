const DAY_MS = 24 * 60 * 60 * 1000;

function startOfDay(timestamp: number): number {
  const date = new Date(timestamp);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
}

/** "Today", "Yesterday", or a short date such as "Mon, 2 Dec" (locale-aware). */
export function dayLabel(timestamp: number, now: number = Date.now(), locale?: string): string {
  const diffDays = Math.round((startOfDay(now) - startOfDay(timestamp)) / DAY_MS);
  if (diffDays === 0) return "Today";
  if (diffDays === 1) return "Yesterday";
  const sameYear = new Date(timestamp).getFullYear() === new Date(now).getFullYear();
  return new Intl.DateTimeFormat(locale, {
    weekday: "short",
    day: "numeric",
    month: "short",
    ...(sameYear ? {} : { year: "numeric" }),
  }).format(timestamp);
}

export function timeLabel(timestamp: number, locale?: string): string {
  return new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit" }).format(timestamp);
}

export interface DayGroup<T> {
  label: string;
  items: T[];
}

/** Groups items (already sorted newest first) into day sections, keeping the input order. */
export function groupByDay<T>(items: readonly T[], getTime: (item: T) => number, now: number = Date.now()): DayGroup<T>[] {
  const groups: DayGroup<T>[] = [];
  for (const item of items) {
    const label = dayLabel(getTime(item), now);
    const last = groups.at(-1);
    if (last && last.label === label) last.items.push(item);
    else groups.push({ label, items: [item] });
  }
  return groups;
}
