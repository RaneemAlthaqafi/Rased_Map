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

export function congestionColor(level: CongestionLevel): { bg: string; fg: string; ring: string } {
  switch (level) {
    case "severe": return { bg: "#E84A41", fg: "#fff", ring: "rgba(232,74,65,0.55)" };
    case "high":   return { bg: "#FABB33", fg: "#1D3761", ring: "rgba(250,187,51,0.55)" };
    case "moderate": return { bg: "#0996D4", fg: "#fff", ring: "rgba(9,150,212,0.45)" };
    case "low":
    default: return { bg: "#4FBBBD", fg: "#0b1f3a", ring: "rgba(79,187,189,0.45)" };
  }
}
