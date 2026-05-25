import type { EventInfo } from "@/lib/api/rased-api";

type Lang = "ar" | "en";

const COUNTRY_AR: Record<string, string> = {
  KSA: "السعودية",
  UAE: "الإمارات",
  Kuwait: "الكويت",
  Bahrain: "البحرين",
  Qatar: "قطر",
  Jordan: "الأردن",
  Oman: "عُمان",
  ME: "الشرق الأوسط",
};

const TYPE_AR: Record<string, string> = {
  major: "حدث رئيسي",
  event: "حدث",
  minor: "ثانوي",
};

const CATEGORY_AR: Record<string, string> = {
  religious: "ديني",
  holiday: "إجازة",
  public: "إجازة عامة",
  national: "وطني",
  school: "تعليمي",
  education: "تعليمي",
  sports: "رياضي",
  sport: "رياضي",
  cultural: "ثقافي",
  weather: "طقس",
  conflict: "تنبيه أمني",
};

const NAME_TRANSLATIONS: Array<[RegExp, string]> = [
  [/\bRamadan\b/gi, "رمضان"],
  [/\bEid\s*(al|-|ul)?\s*Fitr\b/gi, "عيد الفطر"],
  [/\bEid\s*(al|-|ul)?\s*Adha\b/gi, "عيد الأضحى"],
  [/\bHajj\b|\bHaj\b/gi, "الحج"],
  [/\bSaudi\s+National\s+Day\b/gi, "اليوم الوطني السعودي"],
  [/\bNational\s+Day\b/gi, "اليوم الوطني"],
  [/\bFounding\s+Day\b/gi, "يوم التأسيس"],
  [/\bIslamic\s+New\s+Year\b/gi, "رأس السنة الهجرية"],
  [/\bProphet'?s?\s+Birthday\b|\bMawlid\b/gi, "المولد النبوي"],
  [/\bSchool\s+Holiday\b/gi, "إجازة مدرسية"],
  [/\bSchool\b/gi, "المدارس"],
  [/\bHoliday\b/gi, "إجازة"],
  [/\bF1\b|\bFormula\s*1\b/gi, "فورمولا 1"],
  [/\bFootball\b/gi, "كرة القدم"],
  [/\bMarathon\b/gi, "ماراثون"],
  [/\bConflict\b/gi, "تنبيه أمني"],
];

export function cleanEventText(value: string | null | undefined): string {
  const raw = String(value ?? "").trim();
  if (!raw) return "";
  const bad = (raw.match(/[\uFFFD\u00BF\u00C2-\u00C3]/g) || []).length;
  const cleaned = raw.replace(/\s+/g, " ").trim();
  if (cleaned.length > 0 && bad / cleaned.length > 0.25) {
    return cleaned.split("|")[0]?.trim() || cleaned;
  }
  return cleaned;
}

export function translateEventCountry(country: string | null | undefined, lang: Lang): string {
  const value = cleanEventText(country);
  if (!value) return "";
  return lang === "ar" ? (COUNTRY_AR[value] ?? value) : value;
}

export function translateEventType(type: string | null | undefined, lang: Lang): string {
  const value = cleanEventText(type);
  if (!value) return "";
  if (lang !== "ar") return value;
  return TYPE_AR[value.toLowerCase()] ?? value;
}

export function translateEventCategory(category: string | null | undefined, lang: Lang): string {
  const value = cleanEventText(category);
  if (!value) return "";
  if (lang !== "ar") return value;
  return CATEGORY_AR[value.toLowerCase()] ?? value;
}

export function translateEventName(name: string | null | undefined, lang: Lang): string {
  let value = cleanEventText(name);
  if (!value || lang !== "ar") return value;
  NAME_TRANSLATIONS.forEach(([pattern, replacement]) => {
    value = value.replace(pattern, replacement);
  });
  return value;
}

export function eventDisplayName(event: EventInfo, lang: Lang): string {
  return translateEventName(event.name, lang) || (lang === "ar" ? "حدث مؤثر" : "Event");
}

export function eventMetaText(event: EventInfo, lang: Lang): string {
  return [
    translateEventCountry(event.country, lang),
    translateEventType(event.type, lang),
    translateEventCategory(event.category, lang),
  ].filter(Boolean).join(" · ");
}

export function eventSummary(events: EventInfo[], lang: Lang): string {
  if (events.length === 0) return "";
  const first = eventDisplayName(events[0], lang);
  if (events.length === 1) return first;
  return lang === "ar"
    ? `${first} +${events.length - 1}`
    : `${first} +${events.length - 1}`;
}
