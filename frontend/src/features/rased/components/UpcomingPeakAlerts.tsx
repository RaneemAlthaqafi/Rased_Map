"use client";

import { useEffect, useState } from "react";
import { eventDisplayName } from "../lib/eventLabels";
import type { TrafficGroup } from "../lib/trafficFilters";
import {
  fetchEvents,
  fetchHourlyForecast,
  type EventInfo,
  type HourlyForecastPoint,
} from "@/lib/api/rased-api";

/**
 * Upcoming peaks & alerts box.
 *
 * Extracted verbatim from the former OperationalPanel so the dashboard's right
 * column can reuse it without dragging in the whole panel. The peak-detection
 * and severity logic is unchanged — this is a layout refactor only.
 */

export function groupDetailKind(group: number): "passenger" | "cargo" {
  return group === 1 || group === 2 ? "passenger" : "cargo";
}

function formatHour(hour: number, isAr: boolean): string {
  const period = isAr ? (hour >= 12 ? "م" : "ص") : (hour >= 12 ? "PM" : "AM");
  const hour12 = hour % 12 === 0 ? 12 : hour % 12;
  return `${hour12}:00 ${period}`;
}

function localDateKey(date = new Date()): string {
  const year = date.getFullYear();
  const month = `${date.getMonth() + 1}`.padStart(2, "0");
  const day = `${date.getDate()}`.padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function numberText(value: number, lang: "ar" | "en"): string {
  // Latin digits platform-wide (Arabic text elsewhere stays Arabic).
  void lang;
  return new Intl.NumberFormat("en-US", {
    maximumFractionDigits: 0,
  }).format(value);
}

// Compact human duration: minutes under an hour stay in minutes, otherwise
// roll up to hours (+ remaining minutes) so the user never reads "300 دقيقة".
function durationText(minutes: number, lang: "ar" | "en"): string {
  const isAr = lang === "ar";
  if (minutes < 60) {
    return isAr ? `${numberText(minutes, lang)} دقيقة` : `${numberText(minutes, lang)} min`;
  }
  const hours = Math.floor(minutes / 60);
  const rem = minutes % 60;
  let hoursText: string;
  if (isAr) {
    if (hours === 1) hoursText = "ساعة";
    else if (hours === 2) hoursText = "ساعتان";
    else if (hours <= 10) hoursText = `${numberText(hours, lang)} ساعات`;
    else hoursText = `${numberText(hours, lang)} ساعة`;
  } else {
    hoursText = `${numberText(hours, lang)} hr`;
  }
  if (rem === 0) return hoursText;
  const minText = isAr ? `${numberText(rem, lang)} دقيقة` : `${numberText(rem, lang)} min`;
  return isAr ? `${hoursText} و${minText}` : `${hoursText} ${minText}`;
}

type UpcomingPeak = {
  group: TrafficGroup;
  hour: number;
  value: number;
  minutesUntil: number;
  durationMinutes: number;
};

function pickUpcomingPeaks(
  rowsByGroup: Array<{ group: TrafficGroup; rows: HourlyForecastPoint[] }>,
  date: string,
): UpcomingPeak[] {
  const now = new Date();
  const today = localDateKey(now);
  const isToday = date === today;
  const isPast = date < today;
  const nowMinutes = now.getHours() * 60 + now.getMinutes();

  if (isPast) return [];

  const candidates: UpcomingPeak[] = [];
  rowsByGroup.forEach(({ group, rows }) => {
    const byHour = new Map<number, number>();
    rows.forEach((row) => {
      if (row.predicted == null || row.predicted <= 0) return;
      byHour.set(row.hour, (byHour.get(row.hour) ?? 0) + row.predicted);
    });
    const values = Array.from({ length: 24 }, (_, hour) => byHour.get(hour) ?? 0);
    const nonZero = values.filter((value) => value > 0);
    if (nonZero.length === 0) return;

    const max = Math.max(...nonZero);
    const avg = nonZero.reduce((sum, value) => sum + value, 0) / nonZero.length;
    const threshold = Math.max(avg * 1.15, max * 0.72);

    const groupPeaks: UpcomingPeak[] = [];
    values.forEach((value, hour) => {
      if (value <= 0 || value < threshold) return;
      const startMinute = hour * 60;
      if (isToday && startMinute < nowMinutes) return;
      const prev = values[hour - 1] ?? 0;
      const next = values[hour + 1] ?? 0;
      if (value < prev || value < next) return;

      let span = 1;
      for (let nextHour = hour + 1; nextHour < 24; nextHour += 1) {
        if ((values[nextHour] ?? 0) < threshold) break;
        span += 1;
      }

      groupPeaks.push({
        group,
        hour,
        value,
        minutesUntil: isToday ? Math.max(0, startMinute - nowMinutes) : startMinute,
        durationMinutes: span > 1 ? span * 60 : 15,
      });
    });

    if (groupPeaks.length === 0) {
      values
        .map((value, hour) => ({ value, hour }))
        .filter(({ value, hour }) => value > 0 && (!isToday || hour * 60 >= nowMinutes))
        .sort((a, b) => b.value - a.value)
        .slice(0, 1)
        .forEach(({ value, hour }) => {
          groupPeaks.push({
            group,
            hour,
            value,
            minutesUntil: isToday ? Math.max(0, hour * 60 - nowMinutes) : hour * 60,
            durationMinutes: 15,
          });
        });
    }

    candidates.push(...groupPeaks);
  });

  return candidates
    .sort((a, b) => a.minutesUntil - b.minutesUntil || b.value - a.value)
    .slice(0, 3);
}

type PeakSeverity = "critical" | "warning" | "watch";

function peakSeverity(peak: UpcomingPeak, isToday: boolean): PeakSeverity {
  if (!isToday) return "watch";
  if (peak.minutesUntil <= 30) return "critical";
  if (peak.minutesUntil <= 90) return "warning";
  return "watch";
}

// Two user-facing states (per UX notes): a near, prominent peak reads as
// "ذروة قادمة"; everything softer (early/monitoring) reads as "تنبيه".
function severityLabel(sev: PeakSeverity, isAr: boolean): string {
  if (sev === "critical") return isAr ? "ذروة قادمة" : "Upcoming peak";
  return isAr ? "تنبيه" : "Alert";
}

function groupShort(group: TrafficGroup, isAr: boolean): string {
  const labels: Record<TrafficGroup, { ar: string; en: string }> = {
    1: { ar: "قدوم", en: "Arrival" },
    2: { ar: "مغادرة", en: "Departure" },
    3: { ar: "استيراد", en: "Import" },
    4: { ar: "تصدير", en: "Export" },
  };
  return isAr ? labels[group].ar : labels[group].en;
}

function SeverityIcon({ sev }: { sev: PeakSeverity }) {
  // "ذروة قادمة" → urgent peak triangle; "تنبيه" (warning/watch) → alert bell.
  if (sev === "critical") {
    return (
      <svg viewBox="0 0 24 24" aria-hidden>
        <path d="M12 3 2.5 20h19L12 3Z" />
        <path d="M12 10v4" />
        <path d="M12 17.5v.01" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" aria-hidden>
      <path d="M18 9a6 6 0 0 0-12 0c0 6-2.5 7-2.5 7h17S18 15 18 9Z" />
      <path d="M10 20a2 2 0 0 0 4 0" />
    </svg>
  );
}

function IconClock() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.5V12l3 2" />
    </svg>
  );
}

function IconArrowDownRight() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden>
      <path d="M7 7h10v10" />
      <path d="M7 17 17 7" />
    </svg>
  );
}

function GroupIcon({ kind }: { kind: "passenger" | "cargo" }) {
  if (kind === "cargo") {
    return (
      <svg viewBox="0 0 24 24" aria-hidden>
        <path d="M2 6h11v9H2zM13 9h5l3 3v3h-8z" />
        <circle cx="6.5" cy="17.5" r="1.7" />
        <circle cx="17.5" cy="17.5" r="1.7" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" aria-hidden>
      <circle cx="9" cy="7.5" r="3" />
      <path d="M3.5 20c0-3.6 2.5-6 5.5-6s5.5 2.4 5.5 6" />
      <path d="M16 5.2a3 3 0 0 1 0 5.6M17.5 20c0-2.7-1-4.8-2.7-5.6" />
    </svg>
  );
}

function IconCalm() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden>
      <circle cx="12" cy="12" r="9" />
      <path d="M8.5 12.5 11 15l4.5-5" />
    </svg>
  );
}

function eventPriority(event: EventInfo): number {
  const type = String(event.type ?? "").toLowerCase();
  if (type.includes("major")) return 3;
  if (type.includes("event")) return 2;
  return 1;
}

function pickPeakEvent(events: EventInfo[]): EventInfo | null {
  return [...events].sort((a, b) => eventPriority(b) - eventPriority(a))[0] ?? null;
}

export function UpcomingPeakAlerts({
  portCd,
  date,
  lang,
  activeGroup = null,
  showDetailsAction = true,
  onInspectPeak,
}: {
  portCd: number;
  date: string;
  lang: "ar" | "en";
  activeGroup?: TrafficGroup | null;
  showDetailsAction?: boolean;
  onInspectPeak?: (date: string, group: TrafficGroup) => void;
}) {
  const isAr = lang === "ar";
  const isToday = date === localDateKey();
  const [loading, setLoading] = useState(true);
  const [peaks, setPeaks] = useState<UpcomingPeak[]>([]);
  const [events, setEvents] = useState<EventInfo[]>([]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setPeaks([]);
    setEvents([]);

    if (!Number.isFinite(portCd)) {
      setLoading(false);
      return;
    }

    const groups: TrafficGroup[] = activeGroup ? [activeGroup] : [1, 2, 3, 4];
    Promise.all(
      groups.map((group) =>
        fetchHourlyForecast({ port_cd: portCd, group, date })
          .then((rows) => ({ group, rows }))
          .catch(() => ({ group, rows: [] })),
      ),
    )
      .then((rowsByGroup) => {
        if (cancelled) return;
        setPeaks(pickUpcomingPeaks(rowsByGroup, date));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [portCd, date, activeGroup]);

  useEffect(() => {
    let cancelled = false;
    if (!Number.isFinite(portCd)) {
      setEvents([]);
      return;
    }
    fetchEvents({ port_cd: portCd, date })
      .then((items) => {
        if (!cancelled) setEvents(items);
      })
      .catch(() => {
        if (!cancelled) setEvents([]);
      });
    return () => {
      cancelled = true;
    };
  }, [portCd, date]);

  const title = isAr ? "الذروة القادمة والتنبيهات" : "Upcoming peaks & alerts";
  // Inline legend clarifies the two states without extra UI clutter.
  const subtitle = isAr
    ? "ذروة قادمة: ارتفاع وشيك · تنبيه: متابعة مبكرة"
    : "Upcoming peak: imminent rise · Alert: early watch";

  return (
    <section className="rased-peak-alerts" aria-label={title}>
      <div className="rased-peak-alerts-head">
        <div>
          <h3>{title}</h3>
          <p>{subtitle}</p>
        </div>
      </div>

      {loading ? (
        <div className="rased-peak-alert-loading">
          {isAr ? "جاري تحليل الذروة القادمة..." : "Analyzing upcoming peaks..."}
        </div>
      ) : peaks.length === 0 ? (
        <div className="rased-peak-alert-empty">
          <IconCalm />
          <span>{isAr ? "لا توجد ذروة قادمة متوقعة" : "No upcoming peaks expected"}</span>
        </div>
      ) : (
        <div className="rased-peak-alert-list">
          {peaks.map((peak) => {
            const sev = peakSeverity(peak, isToday);
            const event = pickPeakEvent(events);
            const eventName = event ? eventDisplayName(event, lang) : "";
            const soonText =
              peak.minutesUntil <= 0
                ? (isAr ? "الآن" : "Now")
                : (isAr
                    ? `بعد ${durationText(peak.minutesUntil, lang)}`
                    : `in ${durationText(peak.minutesUntil, lang)}`);
            const durationLabel = isAr
              ? `لمدة ${durationText(peak.durationMinutes, lang)}`
              : durationText(peak.durationMinutes, lang);
            // Only two visual states now: peak (critical) vs alert (everything else).
            const visual = sev === "critical" ? "critical" : "warning";
            const canInspect = Boolean(onInspectPeak);
            const keyboardCard = canInspect && !showDetailsAction;
            const inspect = () => onInspectPeak?.(date, peak.group);
            return (
              <article
                key={`${peak.group}-${peak.hour}`}
                className={`rased-peak-alert is-${visual} ${canInspect ? "is-clickable" : ""}`}
                role={keyboardCard ? "button" : undefined}
                tabIndex={keyboardCard ? 0 : undefined}
                onClick={canInspect ? inspect : undefined}
                onKeyDown={
                  keyboardCard
                    ? (event) => {
                        if (event.key === "Enter" || event.key === " ") {
                          event.preventDefault();
                          inspect();
                        }
                      }
                    : undefined
                }
              >
                <header className="rased-peak-alert-top">
                  <span className="rased-peak-alert-sev">
                    <SeverityIcon sev={sev} />
                    <strong>{severityLabel(sev, isAr)}</strong>
                  </span>
                  <span className="rased-peak-alert-hour">
                    <IconClock />
                    <b>{formatHour(peak.hour, isAr)}</b>
                  </span>
                </header>

                <div className="rased-peak-alert-main">
                  <span className="rased-peak-alert-count">{numberText(Math.round(peak.value), lang)}</span>
                  <span className={`rased-peak-alert-group is-g${peak.group}`}>
                    <GroupIcon kind={groupDetailKind(peak.group)} />
                    {groupShort(peak.group, isAr)}
                  </span>
                </div>

                <div className="rased-peak-alert-when">
                  {isToday ? <span>{soonText}</span> : null}
                  <span>{durationLabel}</span>
                  {event ? <span className="rased-peak-alert-evt">{eventName}</span> : null}
                </div>

                {showDetailsAction && onInspectPeak ? (
                  <button
                    type="button"
                    className="rased-peak-alert-action"
                    onClick={(event) => {
                      event.stopPropagation();
                      inspect();
                    }}
                  >
                    <span>{isAr ? "التفاصيل" : "Details"}</span>
                    <IconArrowDownRight />
                  </button>
                ) : null}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
