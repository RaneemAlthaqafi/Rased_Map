import type { CongestionLevel } from "../types";

export function formatNumAr(n: number): string {
  if (!Number.isFinite(n)) return "—";
  // Platform rule: always Latin digits (and Latin grouping comma), even in the
  // Arabic UI. Arabic *text* stays Arabic; only digits are unified to Latin.
  return new Intl.NumberFormat("en-US").format(Math.round(n));
}

export function formatNumEn(n: number): string {
  if (!Number.isFinite(n)) return "—";
  return new Intl.NumberFormat("en-US").format(Math.round(n));
}

export function formatNum(n: number, lang: "ar" | "en"): string {
  return lang === "ar" ? formatNumAr(n) : formatNumEn(n);
}

export function formatCompact(n: number, lang: "ar" | "en"): string {
  if (!Number.isFinite(n)) return "—";
  return new Intl.NumberFormat(lang === "ar" ? "ar-SA-u-nu-latn" : "en-US", {
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(n);
}

export function formatDateFull(dateStr: string, lang: "ar" | "en"): string {
  const d = new Date(dateStr + "T00:00:00Z");
  return d.toLocaleDateString(lang === "ar" ? "ar-SA-u-ca-gregory-nu-latn" : "en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
  });
}

export function formatTimeShort(iso: string, lang: "ar" | "en"): string {
  const d = new Date(iso);
  return d.toLocaleTimeString(lang === "ar" ? "ar-SA-u-nu-latn" : "en-US", {
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function congestionText(
  level: CongestionLevel,
  lang: "ar" | "en"
): string {
  if (lang === "ar") {
    return level === "severe" ? "ازدحام شديد"
      : level === "high" ? "ازدحام عالٍ"
      : level === "moderate" ? "ازدحام متوسط"
      : "انسيابية جيدة";
  }
  return level === "severe" ? "Severe"
    : level === "high" ? "High"
    : level === "moderate" ? "Moderate"
    : "Smooth";
}

// Classic congestion gradient so markers/tooltips/filter/heat read as one
// system: teal (low) → amber (moderate) → orange (high) → red (severe). Each
// step is clearly distinct, and high + severe sit close in the warm/danger zone.
export function congestionColor(level: CongestionLevel): { bg: string; fg: string; ring: string } {
  switch (level) {
    case "severe": return { bg: "#EA3A4E", fg: "#fff", ring: "rgba(234,58,78,0.55)" };
    case "high":   return { bg: "#F4713A", fg: "#fff", ring: "rgba(244,113,58,0.5)" };
    case "moderate": return { bg: "#F4B63C", fg: "#3a2705", ring: "rgba(244,182,60,0.45)" };
    case "low":
    default: return { bg: "#4FBBBD", fg: "#06232a", ring: "rgba(79,187,189,0.45)" };
  }
}
