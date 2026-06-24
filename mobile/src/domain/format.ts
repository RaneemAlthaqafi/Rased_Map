/**
 * Locale-aware formatting — ported from the web. Uses Intl (available in
 * Hermes). Arabic uses ar-SA (Arabic-Indic digits) and forces the Gregorian
 * calendar with 4-digit years; English uses en-US.
 */
import type { Lang } from "@/i18n";
import type { CongestionLevel } from "./congestion";

export function formatNum(n: number | null | undefined, lang: Lang): string {
  if (n == null || !Number.isFinite(n)) return "—";
  return new Intl.NumberFormat(lang === "ar" ? "ar-SA" : "en-US").format(Math.round(n));
}

export function formatCompact(n: number | null | undefined, lang: Lang): string {
  if (n == null || !Number.isFinite(n)) return "—";
  return new Intl.NumberFormat(lang === "ar" ? "ar-SA" : "en-US", {
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(n);
}

export function formatPercent(n: number | null | undefined, lang: Lang): string {
  if (n == null || !Number.isFinite(n)) return "—";
  const value = new Intl.NumberFormat(lang === "ar" ? "ar-SA" : "en-US", {
    maximumFractionDigits: 0,
  }).format(Math.round(n));
  return lang === "ar" ? `${value}٪` : `${value}%`;
}

export function formatDateFull(dateStr: string, lang: Lang): string {
  const d = new Date(dateStr + "T00:00:00Z");
  return d.toLocaleDateString(lang === "ar" ? "ar-SA-u-ca-gregory" : "en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
  });
}

export function formatWeekdayShort(dateStr: string, lang: Lang): string {
  const d = new Date(dateStr + "T00:00:00Z");
  return d.toLocaleDateString(lang === "ar" ? "ar-SA-u-ca-gregory" : "en-US", {
    weekday: "short",
  });
}

export function formatHour(hour: number, lang: Lang): string {
  const h = Math.max(0, Math.min(23, Math.round(hour)));
  const d = new Date(Date.UTC(2026, 0, 1, h, 0, 0));
  return d.toLocaleTimeString(lang === "ar" ? "ar-SA" : "en-US", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "UTC",
    hour12: false,
  });
}

/** Relative "x ago" string from an ISO timestamp, for the freshness bar. */
export function formatRelative(iso: string | null | undefined, lang: Lang, now = Date.now()): string {
  if (!iso) return "—";
  const then = new Date(iso).getTime();
  if (!Number.isFinite(then)) return "—";
  const diffSec = Math.max(0, Math.round((now - then) / 1000));
  const rtf = new Intl.RelativeTimeFormat(lang === "ar" ? "ar" : "en", { numeric: "auto" });
  if (diffSec < 60) return rtf.format(-diffSec, "second");
  const diffMin = Math.round(diffSec / 60);
  if (diffMin < 60) return rtf.format(-diffMin, "minute");
  const diffHr = Math.round(diffMin / 60);
  if (diffHr < 24) return rtf.format(-diffHr, "hour");
  return rtf.format(-Math.round(diffHr / 24), "day");
}

export function congestionText(level: CongestionLevel, lang: Lang): string {
  if (lang === "ar") {
    return level === "severe"
      ? "ازدحام شديد"
      : level === "high"
        ? "ازدحام عالٍ"
        : level === "moderate"
          ? "ازدحام متوسط"
          : "انسيابية جيدة";
  }
  return level === "severe" ? "Severe" : level === "high" ? "High" : level === "moderate" ? "Moderate" : "Smooth";
}
