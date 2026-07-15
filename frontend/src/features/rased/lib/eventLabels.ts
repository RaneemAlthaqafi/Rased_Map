import type { EventInfo } from "@/lib/api/rased-api";

type Lang = "ar" | "en";

const AR_EVENT_FALLBACK = "\u062d\u062f\u062b \u0645\u0624\u062b\u0631";
const META_SEPARATOR = " \u00b7 ";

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

function eventLabel(
  value: string | null | undefined,
  lang: Lang,
  valueAr?: string | null,
): string {
  if (lang === "ar") {
    const arabic = cleanEventText(valueAr);
    if (arabic) return arabic;
  }
  return cleanEventText(value);
}

export function translateEventCountry(
  country: string | null | undefined,
  lang: Lang,
  countryAr?: string | null,
): string {
  return eventLabel(country, lang, countryAr);
}

export function translateEventType(
  type: string | null | undefined,
  lang: Lang,
  typeAr?: string | null,
): string {
  return eventLabel(type, lang, typeAr);
}

export function translateEventCategory(
  category: string | null | undefined,
  lang: Lang,
  categoryAr?: string | null,
): string {
  return eventLabel(category, lang, categoryAr);
}

export function translateEventBehavior(
  behavior: string | null | undefined,
  lang: Lang,
  behaviorAr?: string | null,
): string {
  return eventLabel(behavior, lang, behaviorAr);
}

export function translateEventName(
  name: string | null | undefined,
  lang: Lang,
  nameAr?: string | null,
): string {
  return eventLabel(name, lang, nameAr);
}

export function eventDisplayName(event: EventInfo, lang: Lang): string {
  return translateEventName(event.name, lang, event.name_ar) || (lang === "ar" ? AR_EVENT_FALLBACK : "Event");
}

export function eventMetaText(event: EventInfo, lang: Lang): string {
  return [
    translateEventCountry(event.country, lang, event.country_ar),
    translateEventType(event.type, lang, event.type_ar),
    translateEventCategory(event.category, lang, event.category_ar),
  ].filter(Boolean).join(META_SEPARATOR);
}

export function eventSummary(events: EventInfo[], lang: Lang): string {
  if (events.length === 0) return "";
  const first = eventDisplayName(events[0], lang);
  if (events.length === 1) return first;
  return `${first} +${events.length - 1}`;
}
