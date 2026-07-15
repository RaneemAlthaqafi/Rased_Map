"use client";

import { useEffect, useState } from "react";
import { RasedPageContent, type RasedPageInitialState } from "@/features/rased/components/RasedPageContent";
import { useI18n } from "@/lib/i18n/context";
import type { Timeframe } from "@/features/rased/types";

/** Parses the QA query params on the client (avoids Suspense/prerender
    constraints of useSearchParams in a force-static page). */
export function QaFullPageClient() {
  const { setLang } = useI18n();
  const [initial, setInitial] = useState<RasedPageInitialState | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const tf = params.get("tf");
    const theme = params.get("theme");
    const langParam = params.get("lang");
    const dateParam = params.get("date");
    const selectedDate = dateParam && /^\d{4}-\d{2}-\d{2}$/.test(dateParam) ? dateParam : undefined;
    if (langParam === "en" || langParam === "ar") setLang(langParam);
    setInitial({
      portCd: params.get("port"),
      timeframe: tf === "week" || tf === "month" || tf === "day" ? (tf as Timeframe) : undefined,
      selectedDate,
      theme: theme === "light" ? "light" : theme === "dark" ? "dark" : undefined,
    });
  }, [setLang]);

  if (!initial) return null;
  return <RasedPageContent initial={initial} />;
}
