"use client";

import { useI18n } from "@/lib/i18n/context";

interface Props {
  lastUpdatedAt: string | null;
}

/**
 * Bottom status strip — LIVE indicator + last refresh time.
 * Day/Week/Month moved to the top KPI bar.
 */
export function TimeframeStrip({ lastUpdatedAt }: Props) {
  const { lang } = useI18n();

  return (
    <div className="rased-strip" dir={lang === "ar" ? "rtl" : "ltr"}>
      <div className="rased-strip-live">
        <span className="rased-strip-pulse" />
        {lang === "ar" ? "مباشر" : "LIVE"}
      </div>

      <div className="rased-strip-meta">
        {lastUpdatedAt ? (
          <>
            <span className="rased-strip-meta-lbl">{lang === "ar" ? "آخر تحديث" : "Last refresh"}</span>
            <span className="rased-strip-meta-val">
              {new Date(lastUpdatedAt).toLocaleTimeString(
                lang === "ar" ? "ar-SA-u-nu-latn" : "en-US",
                { hour: "2-digit", minute: "2-digit" }
              )}
            </span>
          </>
        ) : null}
      </div>
    </div>
  );
}
