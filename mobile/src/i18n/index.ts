import { getLocales } from "expo-localization";
import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import { I18nManager } from "react-native";

import ar from "./ar.json";
import en from "./en.json";

export type Lang = "ar" | "en";

export const RTL_LANGS: Lang[] = ["ar"];

/** Default to Arabic, but respect the device language if it is one we support. */
function detectInitialLang(): Lang {
  const device = getLocales()?.[0]?.languageCode;
  return device === "en" ? "en" : "ar";
}

export function isRTL(lang: Lang): boolean {
  return RTL_LANGS.includes(lang);
}

/**
 * Align the native layout direction with the language. A real change of RTL
 * mode requires a reload to fully take effect (RN limitation) — callers that
 * switch language at runtime should prompt a restart when `changed` is true.
 */
export function applyDirection(lang: Lang): { changed: boolean } {
  const shouldRTL = isRTL(lang);
  const changed = I18nManager.isRTL !== shouldRTL;
  I18nManager.allowRTL(shouldRTL);
  I18nManager.forceRTL(shouldRTL);
  return { changed };
}

const initialLang = detectInitialLang();

// eslint-disable-next-line import/no-named-as-default-member
void i18n.use(initReactI18next).init({
  resources: { ar: { translation: ar }, en: { translation: en } },
  lng: initialLang,
  fallbackLng: "ar",
  interpolation: { escapeValue: false },
  returnNull: false,
});

applyDirection(initialLang);

export default i18n;
