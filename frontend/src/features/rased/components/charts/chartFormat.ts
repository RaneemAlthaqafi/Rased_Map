/**
 * Formatting helpers for the Rased chart system. Numbers stay Latin digits with
 * grouping even in the Arabic UI (platform rule, see lib/format.ts); only the
 * surrounding words are Arabic.
 */
import { formatNum } from "../../lib/format";

const AR_WEEKDAY = ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];
const EN_WEEKDAY = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** Latin-grouped integer, e.g. 4820 → "4,820". */
export function chartNum(value: number, lang: "ar" | "en" = "ar"): string {
  return formatNum(value, lang);
}

/** Hour-of-day on a 24h clock: 0 → "00:00", 15 → "15:00". */
export function hourLabel(hour: number): string {
  return `${String(((hour % 24) + 24) % 24).padStart(2, "0")}:00`;
}

/** Weekday name for a YYYY-MM-DD date (UTC to avoid TZ drift). */
export function weekdayLabel(date: string, lang: "ar" | "en" = "ar"): string {
  const dow = new Date(`${date}T00:00:00Z`).getUTCDay();
  return (lang === "ar" ? AR_WEEKDAY : EN_WEEKDAY)[dow];
}

/** Short "12 يونيو" style day+month label. */
export function dayMonthLabel(date: string, lang: "ar" | "en" = "ar"): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString(
    lang === "ar" ? "ar-SA-u-ca-gregory-nu-latn" : "en-US",
    { day: "numeric", month: "short", timeZone: "UTC" },
  );
}

/** Inclusive "1–7 يونيو" range label for a month's weekly bucket. */
export function weekRangeLabel(fromDate: string, toDate: string, lang: "ar" | "en" = "ar"): string {
  const from = new Date(`${fromDate}T00:00:00Z`);
  const to = new Date(`${toDate}T00:00:00Z`);
  const fromDay = new Intl.NumberFormat(lang === "ar" ? "ar-SA-u-nu-latn" : "en-US").format(from.getUTCDate());
  const month = to.toLocaleDateString(lang === "ar" ? "ar-SA-u-ca-gregory-nu-latn" : "en-US", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });
  return `${fromDay}–${month}`;
}

/** "الأسبوع 1" fallback bucket label. */
export function weekOrdinalLabel(index: number, lang: "ar" | "en" = "ar"): string {
  const n = new Intl.NumberFormat(lang === "ar" ? "ar-SA-u-nu-latn" : "en-US").format(index + 1);
  return lang === "ar" ? `الأسبوع ${n}` : `Week ${n}`;
}
