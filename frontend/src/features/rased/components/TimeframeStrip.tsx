"use client";

import { useEffect, useMemo, useState } from "react";
import { fetchDataStatus, type DataStatusResponse } from "@/lib/api/rased-api";
import { useI18n } from "@/lib/i18n/context";

/**
 * Bottom status strip — honest data-freshness indicator.
 *
 * Rased is upload-based, not real-time: what the dashboard shows is the latest
 * validated file per channel, so this strip surfaces "how old is that file"
 * from the public /api/data-status endpoint instead of implying a live feed
 * (the old LIVE pulse is intentionally gone — see docs/Rassed_Workflow.html
 * §12 "Current risks").
 */

const POLL_MS = 5 * 60_000;
// A daily export cadence with some slack: older than this reads as "stale".
const STALE_AFTER_MS = 26 * 3_600_000;

const CHANNEL_LABELS: Record<string, { ar: string; en: string }> = {
  predictions: { ar: "التوقعات", en: "Forecast" },
  actuals: { ar: "الفعلي", en: "Actuals" },
  aligned: { ar: "التوقع المعتمد", en: "Aligned forecast" },
  events: { ar: "الأحداث", en: "Events" },
  qmo_lanes: { ar: "موارد المنافذ", en: "QMO resources" },
};

function relativeAge(iso: string, now: number, isAr: boolean): string {
  const ms = Math.max(0, now - new Date(iso).getTime());
  const minutes = Math.round(ms / 60_000);
  if (minutes < 60) {
    if (minutes < 2) return isAr ? "قبل لحظات" : "just now";
    return isAr ? `قبل ${minutes} دقيقة` : `${minutes} min ago`;
  }
  const hours = Math.floor(minutes / 60);
  if (hours < 48) {
    if (isAr) {
      if (hours === 1) return "قبل ساعة";
      if (hours === 2) return "قبل ساعتين";
      return hours <= 10 ? `قبل ${hours} ساعات` : `قبل ${hours} ساعة`;
    }
    return hours === 1 ? "1 hr ago" : `${hours} hrs ago`;
  }
  const days = Math.floor(hours / 24);
  if (isAr) {
    if (days === 1) return "قبل يوم";
    if (days === 2) return "قبل يومين";
    return days <= 10 ? `قبل ${days} أيام` : `قبل ${days} يوماً`;
  }
  return `${days} days ago`;
}

function absoluteStamp(iso: string, isAr: boolean): string {
  return new Date(iso).toLocaleString(isAr ? "ar-SA-u-ca-gregory-nu-latn" : "en-US", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

type Freshness = "fresh" | "stale" | "unknown";

export function TimeframeStrip() {
  const { lang } = useI18n();
  const isAr = lang === "ar";
  const [status, setStatus] = useState<DataStatusResponse | null>(null);
  const [failed, setFailed] = useState(false);
  // Re-render clock so relative ages don't freeze between polls.
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    let cancelled = false;
    const load = () => {
      fetchDataStatus()
        .then((payload) => {
          if (cancelled) return;
          setStatus(payload);
          setFailed(false);
          setNow(Date.now());
        })
        .catch(() => {
          // Older backend without /api/data-status, or network hiccup —
          // degrade to a neutral badge rather than showing anything fake.
          if (!cancelled) setFailed(true);
        });
    };
    load();
    const timer = window.setInterval(load, POLL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, []);

  const summary = useMemo(() => {
    if (!status) return null;
    const loaded = Object.entries(status.channels ?? {}).filter(
      ([, c]) => c?.loaded && c.last_modified,
    );
    if (loaded.length === 0) return null;
    const newest = loaded.reduce((best, cur) =>
      (cur[1].last_modified ?? "") > (best[1].last_modified ?? "") ? cur : best,
    );
    const newestIso = newest[1].last_modified as string;
    const freshness: Freshness =
      now - new Date(newestIso).getTime() > STALE_AFTER_MS ? "stale" : "fresh";
    const breakdown = loaded
      .map(([key, c]) => {
        const label = CHANNEL_LABELS[key] ? (isAr ? CHANNEL_LABELS[key].ar : CHANNEL_LABELS[key].en) : key;
        return `${label}: ${relativeAge(c.last_modified as string, now, isAr)}`;
      })
      .join(" · ");
    return { newestIso, freshness, breakdown };
  }, [status, now, isAr]);

  const freshness: Freshness = summary ? summary.freshness : "unknown";
  const sourceLabel = isAr ? "بيانات مرفوعة" : "Uploaded data";
  const metaLabel = isAr ? "آخر رفع للبيانات" : "Latest data upload";

  return (
    <div className="rased-strip" dir={isAr ? "rtl" : "ltr"}>
      <div
        className={`rased-strip-source is-${freshness}`}
        title={
          isAr
            ? "لوحة راصد تعرض أحدث الملفات المرفوعة، وليست بثاً لحظياً"
            : "Rased shows the latest uploaded files, not a live stream"
        }
      >
        <span className="rased-strip-source-dot" aria-hidden />
        {sourceLabel}
      </div>

      <div className="rased-strip-meta" title={summary?.breakdown || undefined}>
        {summary ? (
          <>
            <span className="rased-strip-meta-lbl">{metaLabel}</span>
            <span className="rased-strip-meta-val" dir="ltr">
              {absoluteStamp(summary.newestIso, isAr)}
            </span>
            <span className="rased-strip-meta-cadence">
              ({relativeAge(summary.newestIso, now, isAr)})
            </span>
            {summary.freshness === "stale" ? (
              <span className="rased-strip-stale-warn">
                {isAr ? "قد تكون البيانات غير محدّثة" : "Data may be outdated"}
              </span>
            ) : null}
          </>
        ) : (
          <span className="rased-strip-meta-cadence">
            {failed
              ? (isAr ? "تعذّر التحقق من حداثة البيانات" : "Could not verify data freshness")
              : (isAr ? "يتم التحديث عند رفع ملفات جديدة" : "Updates when new files are uploaded")}
          </span>
        )}
      </div>
    </div>
  );
}
