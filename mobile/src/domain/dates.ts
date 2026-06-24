/** Date helpers operating on YYYY-MM-DD strings in UTC (calendar-only). */

export function toYmd(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export function todayYmd(now = Date.now()): string {
  return toYmd(new Date(now));
}

export function addDays(ymd: string, days: number): string {
  const d = new Date(ymd + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + days);
  return toYmd(d);
}

/** Inclusive window [today - past, today + future]. */
export function windowAround(ymd: string, past: number, future: number) {
  return { from: addDays(ymd, -past), to: addDays(ymd, future) };
}
