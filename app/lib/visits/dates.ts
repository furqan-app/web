/** Calendar dates are captured in the device's timezone and compared as days. */
export function localVisitDate(now = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function isVisitDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

/** Count distinct consecutive calendar days ending on today. */
export function visitStreak(dates: readonly string[], today: string): number {
  if (!isVisitDate(today)) return 0;
  const unique = new Set(dates.filter(isVisitDate));
  const day = new Date(`${today}T00:00:00.000Z`);
  let streak = 0;
  while (unique.has(day.toISOString().slice(0, 10))) {
    streak++;
    day.setUTCDate(day.getUTCDate() - 1);
  }
  return streak;
}
