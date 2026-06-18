"use client";

import { useCallback, useEffect, useMemo, useState, type ReactElement } from "react";
import { useI18n } from "@/lib/i18n/context";
import type { PortSeed } from "../data/ports";
import type {
  DateRange,
  PanelSegment,
  PortOperationalState,
  Timeframe,
} from "../types";
import {
  formatCompact,
  formatDateFull,
  formatNum,
} from "../lib/format";
import { ForecastMiniChart } from "./ForecastMiniChart";
import { HourlyForecastChart } from "./HourlyForecastChart";
import { QmoResourceBoard } from "./QmoResourceBoard";
import { colorForGroup } from "../lib/colors";
import { eventDisplayName, eventSummary } from "../lib/eventLabels";
import { detectPeakWindows } from "../lib/peaks";
import { ShiftCard } from "./ShiftCard";
import { LaneAllocationList } from "./LaneAllocationList";
import {
  fetchEvents,
  fetchForecast,
  fetchHourlyForecast,
  type EventInfo,
  type ForecastPoint,
  type HourlyForecastPoint,
} from "@/lib/api/rased-api";

interface Props {
  port: PortSeed;
  /** May be null while the new port's operational state is still being
      computed — the panel renders a loading body in that case. */
  state: PortOperationalState | null;
  timeframe: Timeframe;
  onTimeframe: (t: Timeframe) => void;
  selectedDate: string;
  onSelectDate: (d: string) => void;
  segment: PanelSegment;
  onSegmentChange: (s: PanelSegment) => void;
  passengerDirection: 1 | 2;
  onPassengerDirectionChange: (group: 1 | 2) => void;
  cargoDirection: 3 | 4;
  onCargoDirectionChange: (group: 3 | 4) => void;
  dateRange: DateRange | null;
  /** Open the day-details side panel for this date. */
  onDayClick?: (date: string, kind?: "passenger" | "cargo" | "all", group?: 1 | 2 | 3 | 4) => void;
  /** Open resource-status side panel. */
  onOpenResourceStatus?: () => void;
  /** Open Mu'een resource assistant side panel. */
  onOpenQmoAssistant?: () => void;
  /** Deselect port + fit map to the whole country. */
  onResetView: () => void;
  onClose: () => void;
}

type View = "list" | "day";
type TrafficGroup = 1 | 2 | 3 | 4;

function segmentToGroup(seg: PanelSegment): number {
  if (seg === "car_in") return 1;
  if (seg === "car_out") return 2;
  if (seg === "truck_in") return 3;
  if (seg === "truck_out") return 4;
  return 0;
}

function groupDetailKind(group: number): "passenger" | "cargo" {
  return group === 1 || group === 2 ? "passenger" : "cargo";
}

function formatHour(hour: number, isAr: boolean): string {
  const period = isAr ? (hour >= 12 ? "م" : "ص") : (hour >= 12 ? "PM" : "AM");
  const hour12 = hour % 12 === 0 ? 12 : hour % 12;
  return `${hour12}:00 ${period}`;
}

// Weekday + day + month, Latin digits (e.g. "الخميس 19 يونيو"). Used in chart
// titles / peak summaries.
function peakDateLabel(date: string, isAr: boolean): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString(
    isAr ? "ar-SA-u-ca-gregory-nu-latn" : "en-US",
    { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" },
  );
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

function UpcomingPeakAlerts({
  portCd,
  date,
  lang,
  onInspectPeak,
}: {
  portCd: number;
  date: string;
  lang: "ar" | "en";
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

    const groups: TrafficGroup[] = [1, 2, 3, 4];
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
  }, [portCd, date]);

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
            return (
              <article key={`${peak.group}-${peak.hour}`} className={`rased-peak-alert is-${visual}`}>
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

                <button
                  type="button"
                  className="rased-peak-alert-action"
                  onClick={() => onInspectPeak?.(date, peak.group)}
                >
                  <span>{isAr ? "التفاصيل" : "Details"}</span>
                  <IconArrowDownRight />
                </button>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}

export function OperationalPanel({
  port,
  state,
  timeframe,
  onTimeframe: _onTimeframe,
  selectedDate,
  onSelectDate,
  segment,
  onSegmentChange,
  passengerDirection,
  onPassengerDirectionChange,
  cargoDirection,
  onCargoDirectionChange,
  dateRange,
  onDayClick,
  onOpenResourceStatus,
  onOpenQmoAssistant,
  onResetView,
  onClose,
}: Props) {
  const { lang } = useI18n();
  const isAr = lang === "ar";
  void _onTimeframe;
  void onSelectDate;

  // Mounted as soon as a port is selected. While the operational state is
  // still being computed (port-switch transition), render a clean header +
  // animated skeleton body so the user sees the new port name immediately
  // instead of a blank slot.
  if (!state) {
    return (
      <aside className="rased-panel rased-panel-loading" dir={isAr ? "rtl" : "ltr"}>
        <div className="rased-panel-head">
          <div className="rased-panel-head-top">
            <div className="rased-panel-title-wrap">
              <div className="rased-panel-eyebrow">
                {isAr ? `منفذ #${port.portCd}` : `Port #${port.portCd}`}
                <span className="rased-panel-region">· {isAr ? port.regionHint : port.regionHintEn}</span>
              </div>
              <h2 className="rased-panel-title">{isAr ? port.nameAr : port.nameEn}</h2>
            </div>
            <div className="rased-panel-head-actions">
              <button type="button" className="rased-panel-close" onClick={onClose} aria-label={isAr ? "إغلاق" : "Close"}>✕</button>
            </div>
          </div>
        </div>
        <div className="rased-panel-body">
          <div className="rased-panel-skeleton" aria-busy="true" aria-live="polite">
            <div className="rased-panel-skeleton-spinner" />
            <p className="rased-panel-skeleton-text">
              {isAr ? "جارٍ تحميل بيانات المنفذ…" : "Loading port data…"}
            </p>
            <div className="rased-panel-skeleton-rows">
              <span className="rased-skel rased-skel-w70" />
              <span className="rased-skel rased-skel-w90" />
              <span className="rased-skel rased-skel-w55" />
              <span className="rased-skel rased-skel-w80" />
            </div>
          </div>
        </div>
      </aside>
    );
  }

  const [view, setView] = useState<View>("list");
  const [showShifts, setShowShifts] = useState(false);
  const [showLanes, setShowLanes] = useState(false);
  // Toggles on the General tab: page-owned so open detail panels update live.
  const paxDir = passengerDirection;
  const cargoDir = cargoDirection;
  // Forecast rows for this port from the backend (empty when offline or no data).
  const [forecastRows, setForecastRows] = useState<ForecastPoint[]>([]);
  const [forecastLoading, setForecastLoading] = useState(true);
  useEffect(() => {
    let cancelled = false;
    setForecastLoading(true);
    setForecastRows([]);
    const portCdNum = parseInt(port.portCd, 10);
    if (!Number.isFinite(portCdNum)) { setForecastLoading(false); return; }
    // If the user picked an explicit From/To from the top bar, honour it.
    // Otherwise default to the last ~30 days so a multi-year actuals file
    // doesn't blow up the response.
    let date_from: string;
    let date_to: string | undefined;
    if (dateRange?.from) {
      date_from = dateRange.from;
      date_to = dateRange.to || undefined;
    } else {
      // Look back far enough to cover the selected period (a multi-year file is
      // still capped by the period, so the response stays bounded). Year pulls
      // ~13 months so a full annual view is possible when the data exists.
      const lookbackDays =
        timeframe === "month" ? 38 :
        timeframe === "week" ? 16 : 10;
      const today = new Date();
      const fromD = new Date(today);
      fromD.setUTCDate(today.getUTCDate() - lookbackDays);
      date_from = fromD.toISOString().slice(0, 10);
    }
    fetchForecast({ port_cd: portCdNum, date_from, date_to })
      .then((rows) => { if (!cancelled) { setForecastRows(rows); setForecastLoading(false); } })
      .catch(() => { if (!cancelled) { setForecastRows([]); setForecastLoading(false); } });
    return () => { cancelled = true; };
  }, [port.portCd, timeframe, dateRange?.from, dateRange?.to]);

  const chartEventRange = useMemo(() => {
    const dates = (forecastRows.length > 0 ? forecastRows.map((row) => row.date) : state.forecast30d.map((row) => row.date))
      .filter(Boolean)
      .sort((a, b) => a.localeCompare(b));
    if (dates.length === 0) return null;
    return { from: dates[0], to: dates[dates.length - 1] };
  }, [forecastRows, state.forecast30d]);
  const [chartEvents, setChartEvents] = useState<EventInfo[]>([]);
  useEffect(() => {
    let cancelled = false;
    setChartEvents([]);
    const portCdNum = parseInt(port.portCd, 10);
    if (!Number.isFinite(portCdNum) || !chartEventRange) return;

    fetchEvents({
      port_cd: portCdNum,
      date_from: chartEventRange.from,
      date_to: chartEventRange.to,
    })
      .then((items) => {
        if (!cancelled) setChartEvents(items);
      })
      .catch(() => {
        if (!cancelled) setChartEvents([]);
      });
    return () => {
      cancelled = true;
    };
  }, [port.portCd, chartEventRange?.from, chartEventRange?.to]);
  const chartEventsByDate = useMemo(() => {
    const map = new Map<string, EventInfo[]>();
    chartEvents.forEach((event) => {
      const key = event.date;
      if (!key) return;
      const bucket = map.get(key) ?? [];
      bucket.push(event);
      map.set(key, bucket);
    });
    return map;
  }, [chartEvents]);

  // Year-over-year baseline: fetch the FULL actuals history for this port
  // (no date filter), then index every actual by (group, MM-DD). For each
  // calendar slot we keep the most recent year that is strictly before the
  // dates currently being viewed — that is "previous year" in practice even
  // when the file only goes back a year or two.
  //
  // Why no date filter: the frontend's previous attempt fetched a sliding
  // -1y window, which silently failed whenever the actuals file didn't have
  // exact same-day-last-year coverage. Fetching everything is one round-trip
  // and the response stays small (one port, daily granularity).
  const [prevYearMap, setPrevYearMap] = useState<Map<string, number>>(new Map());
  useEffect(() => {
    let cancelled = false;
    setPrevYearMap(new Map());
    const portCdNum = parseInt(port.portCd, 10);
    if (!Number.isFinite(portCdNum)) return;

    fetchForecast({ port_cd: portCdNum })
      .then((rows) => {
        if (cancelled) return;
        // Reference year: the latest year visible in the current window. Any
        // actual from a strictly earlier year is a candidate for "last year".
        const refYears = rows
          .map((r) => parseInt(r.date.slice(0, 4), 10))
          .filter((y) => Number.isFinite(y));
        const refYear = refYears.length ? Math.max(...refYears) : new Date().getUTCFullYear();

        // Per (group, MM-DD): pick the most recent actual whose year < refYear.
        const best = new Map<string, { year: number; actual: number }>();
        rows.forEach((r) => {
          if (r.actual == null) return;
          const yr = parseInt(r.date.slice(0, 4), 10);
          if (!Number.isFinite(yr) || yr >= refYear) return;
          const key = `${r.group}|${r.date.slice(5)}`; // "g|MM-DD"
          const cur = best.get(key);
          if (!cur || yr > cur.year) best.set(key, { year: yr, actual: r.actual });
        });

        const map = new Map<string, number>();
        best.forEach((v, k) => map.set(k, v.actual));
        setPrevYearMap(map);
      })
      .catch(() => { if (!cancelled) setPrevYearMap(new Map()); });
    return () => { cancelled = true; };
  }, [port.portCd]);

  // A port is "operational" only when we have actual forecast values to plot.
  // Ports that show up in the actuals file but not in the predictions (e.g.,
  // Rub' al Khali 48, Jadidat Arar 90) come back with `forecastRows` full of
  // historical actuals but every `predicted` field null — that is NOT enough
  // to drive the dashboard, so we treat them as data-insufficient and surface
  // the overlay instead.
  const hasPredictions = forecastRows.some((r) => r.predicted != null);

  // Restrict a chart series to the active timeframe window. When the user
  // has set an explicit From/To range from the top bar, that range owns the
  // chart entirely and we skip the timeframe slicing (otherwise Week + an
  // explicit range would compete for the same axis).
  const windowSeries = useCallback(
    (series: import("../types").ForecastSeriesPoint[]): import("../types").ForecastSeriesPoint[] => {
      if (dateRange?.from) return series; // backend already filtered by range
      // FUTURE-ONLY horizon: the operational chart starts at TODAY and looks
      // forward (Week = today + next 6, Month = today + next 29). Historical days
      // are intentionally hidden — they're only kept for internal calculations.
      const win = timeframe === "month" ? 30 : timeframe === "week" ? 7 : 1;
      const todayStr = new Date().toISOString().slice(0, 10);
      let startIdx = series.findIndex((s) => s.date >= todayStr);
      // No future data at all → fall back to the most recent window so the chart
      // isn't blank (still no fabricated points).
      if (startIdx < 0) startIdx = Math.max(0, series.length - win);
      return series.slice(startIdx, Math.min(series.length, startIdx + win));
    },
    [timeframe, dateRange?.from],
  );

  // Merge forecast rows across any set of groups into a single daily series
  // (summing predicted + actual per date). Used to render ONE line chart
  // for the whole port (general) or one line per segment tab.
  const mergedSeries = useCallback(
    (groups?: number[]): import("../types").ForecastSeriesPoint[] => {
      const filtered = groups && groups.length
        ? forecastRows.filter((r) => groups.includes(r.group))
        : forecastRows;
      if (filtered.length === 0) return [];
      const byDate = new Map<string, {
        pred: number; act: number; py: number;
        hasPred: boolean; hasAct: boolean; hasPY: boolean;
        portCd: number;
      }>();
      filtered.forEach((r) => {
        const bucket = byDate.get(r.date) ?? {
          pred: 0, act: 0, py: 0,
          hasPred: false, hasAct: false, hasPY: false,
          portCd: r.port_cd,
        };
        if (r.predicted != null) { bucket.pred += r.predicted; bucket.hasPred = true; }
        if (r.actual != null) { bucket.act += r.actual; bucket.hasAct = true; }
        // Year-over-year: same MM-DD, same group.
        const monthDay = r.date.slice(5);
        const py = prevYearMap.get(`${r.group}|${monthDay}`);
        if (py != null) { bucket.py += py; bucket.hasPY = true; }
        byDate.set(r.date, bucket);
      });
      const todayStr = new Date().toISOString().slice(0, 10);
      return Array.from(byDate.entries())
        .sort((a, b) => a[0].localeCompare(b[0]))
        .map(([date, v]) => ({
          portCd: String(v.portCd),
          date,
          predictedVehicles: v.hasPred ? Math.round(v.pred) : 0,
          predictedPassengers: v.hasPred ? Math.round(v.pred) : 0,
          predictedTrucks: v.hasPred ? Math.round(v.pred) : 0,
          congestionEstimate: 50,
          isToday: date === todayStr,
          isPrediction: date >= todayStr,
          actualVehicles: v.hasAct ? Math.round(v.act) : undefined,
          prevYearActual: v.hasPY ? Math.round(v.py) : undefined,
        }));
    },
    [forecastRows, prevYearMap],
  );

  const visibleCards = useMemo(() => {
    let days = state.recentDays;
    if (dateRange) {
      days = days.filter((d) => d.date >= dateRange.from && d.date <= dateRange.to);
      // When the user picks an explicit range, show it exactly (oldest→newest).
      return [...days].reverse();
    }
    // No explicit range → show today + upcoming days for the selected period.
    // Day = today only, Week = 7, Month = 30, Year = 365 — so each period is
    // distinct (previously Day and Month both showed 30, which didn't match).
    const forwardCount =
      timeframe === "day" ? 1 :
      timeframe === "week" ? 7 : 30;
    const todayIdx = days.findIndex((d) => d.isToday);
    if (todayIdx < 0) return days.slice(-forwardCount).reverse();
    const slice = days.slice(todayIdx, todayIdx + forwardCount);
    // Keep today at the top, future below → already chronological, no reverse.
    return slice;
  }, [state.recentDays, timeframe, dateRange]);

  const selectedCard =
    visibleCards.find((x) => x.date === selectedDate) ??
    visibleCards[0];

  const goBack = () => setView("list");

  useEffect(() => {
    setView("list");
  }, [port.portCd, segment]);

  const portName = isAr ? port.nameAr : port.nameEn;
  const region = isAr ? port.regionHint : port.regionHintEn;

  // Person silhouette — used for passenger tabs.
  // Arrow direction: right = departure (مغادرة), left = arrival (قدوم).
  const PersonOut = () => (
    <g fill="currentColor" stroke="none">
      {/* head */}
      <circle cx="12" cy="6.5" r="3" />
      {/* body */}
      <path d="M7 20c0-2.76 2.24-5 5-5s5 2.24 5 5" />
      {/* arrow → */}
      <path d="M16.5 10.5h4M18.5 8.5l2 2-2 2" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
    </g>
  );

  const PersonIn = () => (
    <g fill="currentColor" stroke="none">
      {/* head */}
      <circle cx="12" cy="6.5" r="3" />
      {/* body */}
      <path d="M7 20c0-2.76 2.24-5 5-5s5 2.24 5 5" />
      {/* arrow ← */}
      <path d="M7.5 10.5h-4M5.5 8.5l-2 2 2 2" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
    </g>
  );

  const TruckSilhouette = () => (
    <g fill="currentColor" stroke="none">
      {/* cargo box (left) */}
      <rect x="2.6" y="9.2" width="7.6" height="6.4" rx="0.7" />
      {/* cab (right) */}
      <path d="M10.2 11.2h4l2.6 2.4v2h-6.6z" />
      {/* wheels */}
      <circle cx="5.8" cy="16.4" r="1.25" fill="#04252a" />
      <circle cx="13.8" cy="16.4" r="1.25" fill="#04252a" />
    </g>
  );

  const segments: Array<{
    key: PanelSegment;
    ar: string;
    en: string;
    icon: ReactElement;
  }> = [
    {
      key: "general", ar: "عام", en: "General",
      icon: (
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <circle cx="12" cy="12" r="8.5" />
          <path d="M12 7.5v4.8l3 2.6" />
        </svg>
      ),
    },
    {
      key: "car_out", ar: "مغادرة", en: "Departure",
      icon: (
        <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden>
          <PersonOut />
        </svg>
      ),
    },
    {
      key: "car_in", ar: "قدوم", en: "Arrival",
      icon: (
        <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden>
          <PersonIn />
        </svg>
      ),
    },
    {
      key: "truck_out", ar: "تصدير", en: "Export",
      icon: (
        <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden>
          <g transform="translate(24 0) scale(-1 1)"><TruckSilhouette /></g>
        </svg>
      ),
    },
    {
      key: "truck_in", ar: "استيراد", en: "Import",
      icon: (
        <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden>
          <TruckSilhouette />
        </svg>
      ),
    },
  ];

  // The general (عام) view is hidden on Week/Month. If it was the active
  // segment, fall back to the first directional one so tabs + content stay in sync.
  useEffect(() => {
    if (timeframe !== "day" && segment === "general") {
      onSegmentChange("car_out");
    }
  }, [timeframe, segment, onSegmentChange]);

  return (
    <aside className="rased-panel" dir={isAr ? "rtl" : "ltr"}>
      {/* HEADER */}
      <div className="rased-panel-head">
        <div className="rased-panel-head-top">
          {view !== "list" ? (
            <button
              type="button"
              className="rased-panel-back"
              onClick={goBack}
              aria-label={isAr ? "رجوع" : "Back"}
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                {isAr ? <polyline points="9 18 15 12 9 6" /> : <polyline points="15 18 9 12 15 6" />}
              </svg>
              <span>{isAr ? "رجوع" : "Back"}</span>
            </button>
          ) : (
            <div className="rased-panel-title-wrap">
              <div className="rased-panel-eyebrow">
                {isAr ? `منفذ #${port.portCd}` : `Port #${port.portCd}`}
                <span className="rased-panel-region">· {region}</span>
              </div>
              <h2 className="rased-panel-title">{portName}</h2>
            </div>
          )}
          <div className="rased-panel-head-actions">
            <button
              type="button"
              className="rased-panel-reset"
              onClick={onResetView}
              aria-label={isAr ? "إعادة تعيين العرض" : "Reset view"}
              title={isAr ? "إعادة تعيين العرض" : "Reset view"}
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
                <path d="M3 3v5h5" />
              </svg>
            </button>
            <button type="button" className="rased-panel-close" onClick={onClose} aria-label={isAr ? "إغلاق" : "Close"}>✕</button>
          </div>
        </div>

        {view === "day" && selectedCard ? (
          <div className="rased-panel-day-head">
            <div className="rased-panel-day-eyebrow">
              {portName} · {isAr ? selectedCard.weekdayLabel : selectedCard.weekdayLabelEn}
            </div>
            <div className="rased-panel-day-title">{formatDateFull(selectedCard.date, lang)}</div>
          </div>
        ) : null}
      </div>

      {/* BODY */}
      <div className="rased-panel-body">
        {/* No-data overlay — covers the entire body (KPIs/charts/segment cards)
            when this port has nothing in any uploaded source. The header
            stays visible so the user knows which port they're looking at. */}
        {!forecastLoading && !hasPredictions ? (
          <div className="rased-no-data-overlay" role="status" aria-live="polite">
            <div className="rased-no-data-x-grid" aria-hidden>
              {Array.from({ length: 9 }).map((_, i) => (
                <span key={i} className={`rased-no-data-x rased-no-data-x-${i % 4}`}>
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
                    <line x1="6" y1="6" x2="18" y2="18" />
                    <line x1="18" y1="6" x2="6" y2="18" />
                  </svg>
                </span>
              ))}
            </div>
            <div className="rased-no-data-message">
              <h3 className="rased-no-data-headline">
                {isAr ? "بيانات غير كافية لهذا المنفذ" : "Insufficient data available for this port"}
              </h3>
              <p className="rased-no-data-body">
                {isAr
                  ? "لا تتوفر توقعات يومية لهذا المنفذ في الملفات المرفوعة، فلا يمكن عرض منحنى تشغيلي موثوق هنا."
                  : "No daily predictions are available for this port in the uploaded files, so a reliable operational curve cannot be shown."}
              </p>
            </div>
          </div>
        ) : null}

        {/* Hide the body charts/cards entirely when there's no data — the overlay above takes over. */}
        {(forecastLoading || hasPredictions) && (() => null)()}

        {/* General tab: summary only (header KPIs + flow). Other segments
            show the daily cards list so the user can drill into a day. */}
        {(forecastLoading || hasPredictions) && view === "list" && segment !== "general" && (() => {
          const grp = segmentToGroup(segment);
          const accent = colorForGroup(grp);
          const segSeries = forecastRows.length > 0 ? mergedSeries([grp]) : [];
          // Pick the hourly-chart target date: today if it exists in the series,
          // otherwise the earliest available date with a prediction.
          const todayStr = new Date().toISOString().slice(0, 10);
          const datesWithPred = segSeries.filter((p) => p.predictedVehicles > 0).map((p) => p.date);
          const hourlyDate = datesWithPred.includes(todayStr)
            ? todayStr
            : (datesWithPred[0] ?? selectedDate);
          const portCdNum = parseInt(port.portCd, 10);
          const isDay = timeframe === "day";

          // Dynamic, operational title + one-line takeaway (let the text do the
          // work). Peaks computed on the visible (future-only) window.
          const windowed = windowSeries(segSeries);
          const segTitleAr = grp === 1 ? "القدوم" : grp === 2 ? "المغادرة" : grp === 3 ? "الاستيراد" : "التصدير";
          const periodPhraseAr = isDay ? "اليوم" : timeframe === "week" ? "للأسبوع القادم" : "للشهر القادم";
          const periodPhraseEn = isDay ? "today" : timeframe === "week" ? "next 7 days" : "next 30 days";
          const chartTitle = isAr
            ? `توقعات ${segTitleAr} ${periodPhraseAr}`
            : `${groupShort(grp as TrafficGroup, false)} forecast · ${periodPhraseEn}`;
          const peakWindows = detectPeakWindows(windowed.map((p) => (p.predictedVehicles > 0 ? p.predictedVehicles : null)));
          const topPeak = !isDay && peakWindows.length > 0 ? windowed[peakWindows[0].peakIndex] : null;
          const takeaway = topPeak
            ? (isAr ? `أعلى ذروة ${peakDateLabel(topPeak.date, isAr)}` : `Highest peak ${peakDateLabel(topPeak.date, isAr)}`)
            : "";
          const todayEvents = isDay ? (chartEventsByDate.get(hourlyDate) ?? []) : [];

          return (
            <>
              <div className="rased-chart-head">
                <h3 className="rased-chart-title">{chartTitle}</h3>
                {takeaway ? <p className="rased-chart-takeaway">{takeaway}</p> : null}
              </div>

              {/* Daily curve — hidden in Day mode (the hourly breakdown takes over). */}
              {!isDay && (
                <section className="rased-sec">
                  {forecastLoading ? (
                    <div className="rased-dual-empty">{isAr ? "جارٍ التحميل…" : "Loading…"}</div>
                  ) : segSeries.length === 0 ? (
                    <div className="rased-dual-empty">
                      {isAr ? "لا توجد بيانات مرفوعة لهذا القسم" : "No uploaded data for this segment"}
                    </div>
                  ) : (
                    <ForecastMiniChart
                      series={windowed}
                      lang={lang}
                      accent={accent}
                      eventsByDate={chartEventsByDate}
                      onPointClick={(date) => onDayClick?.(
                        date,
                        groupDetailKind(grp),
                        grp as TrafficGroup,
                      )}
                    />
                  )}
                </section>
              )}

              {/* Month: top peak windows as compact summary cards (not chart dots). */}
              {!isDay && timeframe === "month" && peakWindows.length > 0 && (
                <section className="rased-sec">
                  <div className="rased-peak-summary" aria-label={isAr ? "أعلى الذروات" : "Top peaks"}>
                    {peakWindows.slice(0, 3).map((w, i) => (
                      <div className="rased-peak-summary-card" key={`${w.peakIndex}-${i}`}>
                        <span className="rased-peak-summary-when">{peakDateLabel(windowed[w.peakIndex].date, isAr)}</span>
                        <strong className="rased-peak-summary-val">{numberText(Math.round(w.value), lang)}</strong>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {/* Hourly breakdown for the target date — predictions only. */}
              {/* Day: events as a small context card beside the hourly chart —
                  never as dots on the chart. Shown only if today has events. */}
              {isDay && !forecastLoading && segSeries.length > 0 && Number.isFinite(portCdNum) && hourlyDate && (
                <section className="rased-sec">
                  <HourlyForecastChart
                    portCd={portCdNum}
                    group={grp}
                    date={hourlyDate}
                    lang={lang}
                    accent={accent}
                  />
                </section>
              )}

              {isDay && todayEvents.length > 0 && (
                <section className="rased-sec">
                  <div className="rased-day-events-card">
                    <span className="rased-day-events-title">{isAr ? "أحداث مؤثرة" : "Notable events"}</span>
                    <span className="rased-day-events-list">{eventSummary(todayEvents, lang)}</span>
                  </div>
                </section>
              )}
              <section className="rased-sec">
                <UpcomingPeakAlerts
                  portCd={parseInt(port.portCd, 10)}
                  date={selectedDate}
                  lang={lang}
                  onInspectPeak={(day, group) => onDayClick?.(day, groupDetailKind(group), group)}
                />
              </section>
              <section className="rased-sec">
                <QmoResourceBoard
                  port={port}
                  selectedDate={selectedDate}
                  lang={lang}
                  onOpenResourceStatus={onOpenResourceStatus}
                  onOpenQmoAssistant={onOpenQmoAssistant}
                />
              </section>
            </>
          );
        })()}

        {(forecastLoading || hasPredictions) && view === "list" && segment === "general" && (() => {
          return (
          <>
            {/* Prominent no-data state — shown when the port has zero rows in
                any uploaded source. Covers the entire General view so the
                operator can't mistake an empty port for real data. */}
            {!forecastLoading && forecastRows.length === 0 && (
              <section className="rased-sec">
                <div className="rased-no-data-card" role="status" aria-live="polite">
                  <div className="rased-no-data-icon" aria-hidden>
                    <svg width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                      <circle cx="12" cy="12" r="9" />
                      <line x1="9" y1="9" x2="15" y2="15" />
                      <line x1="15" y1="9" x2="9" y2="15" />
                    </svg>
                  </div>
                  <h3 className="rased-no-data-title">
                    {isAr ? "لا توجد بيانات لهذا المنفذ" : "No data available for this port"}
                  </h3>
                  <p className="rased-no-data-sub">
                    {isAr
                      ? "لم يتم رفع توقعات أو قيم فعلية تشمل هذا المنفذ. ارفع الملفات من بوابة الإدارة لعرض البيانات."
                      : "No predictions or actuals have been uploaded for this port yet. Upload the files from the admin portal to see data here."}
                  </p>
                </div>
              </section>
            )}

            <section className="rased-sec">
              <UpcomingPeakAlerts
                portCd={parseInt(port.portCd, 10)}
                date={selectedDate}
                lang={lang}
                onInspectPeak={(day, group) => onDayClick?.(day, groupDetailKind(group), group)}
              />
            </section>

            {/* QMO command board: resource readiness, pressure, gaps, and actions. */}
            <section className="rased-sec">
              <QmoResourceBoard
                port={port}
                selectedDate={selectedDate}
                lang={lang}
                onOpenResourceStatus={onOpenResourceStatus}
                onOpenQmoAssistant={onOpenQmoAssistant}
              />
            </section>
          </>
          );
        })()}

        {(forecastLoading || hasPredictions) && view === "day" && selectedCard && (
          <>
            <section className="rased-sec">
              <div className="rased-day-breakdown">
                <div className="rased-day-metric">
                  <div className="rased-day-metric-lbl">{isAr ? "إجمالي متوقع" : "Predicted total"}</div>
                  <div className="rased-day-metric-val">{formatNum(selectedCard.predictedTotal, lang)}</div>
                </div>
                <div className="rased-day-metric">
                  <div className="rased-day-metric-lbl">{isAr ? "مسافرون" : "Passengers"}</div>
                  <div className="rased-day-metric-val">{formatNum(selectedCard.passengerSummary, lang)}</div>
                </div>
                <div className="rased-day-metric">
                  <div className="rased-day-metric-lbl">{isAr ? "شاحنات" : "Cargo"}</div>
                  <div className="rased-day-metric-val">{formatNum(selectedCard.trucksSummary, lang)}</div>
                </div>
                <div className="rased-day-metric">
                  <div className="rased-day-metric-lbl">{isAr ? "سيارات" : "Cars"}</div>
                  <div className="rased-day-metric-val">{formatNum(selectedCard.carsSummary, lang)}</div>
                </div>
              </div>
            </section>

            <section className="rased-sec">
              <div className="rased-forecast-legend rased-forecast-legend-top">
                <span><span className="rased-dot rased-dot-actual" /> {isAr ? "الفعلي" : "Actual"}</span>
                <span><span className="rased-dot rased-dot-predicted" /> {isAr ? "متوقّع" : "Expected"}</span>
              </div>
              <ForecastMiniChart
                series={state.forecast30d}
                lang={lang}
                eventsByDate={chartEventsByDate}
                showTodayMarker={false}
              />
            </section>

            <section className="rased-sec">
              <div className="rased-sec-head">
                <h3>{isAr ? "توزيع الورديات" : "QMO Shifts"}</h3>
                <button
                  type="button"
                  className="rased-sec-toggle"
                  onClick={() => setShowShifts((v) => !v)}
                >
                  {showShifts ? (isAr ? "إخفاء" : "Hide") : (isAr ? "إظهار" : "Show")}
                </button>
              </div>
              {showShifts && (
                <div className="rased-shift-grid">
                  {state.resources.shiftSummaries.map((s) => (
                    <ShiftCard key={s.shiftId} shift={s} lang={lang} />
                  ))}
                </div>
              )}
            </section>

            <section className="rased-sec">
              <div className="rased-sec-head">
                <h3>{isAr ? "المسارات والموارد" : "Lanes & Resources"}</h3>
                <button
                  type="button"
                  className="rased-sec-toggle"
                  onClick={() => setShowLanes((v) => !v)}
                >
                  {showLanes ? (isAr ? "إخفاء" : "Hide") : (isAr ? "إظهار" : "Show")}
                </button>
              </div>
              {showLanes && (
                <>
                  <div className="rased-resource-rollup">
                    <div className="rased-rollup">
                      <div className="rased-rollup-val">{formatNum(state.resources.totalCheckpointStaff, lang)}</div>
                      <div className="rased-rollup-lbl">{isAr ? "إجمالي التفتيش" : "Total checkpoint"}</div>
                    </div>
                    <div className="rased-rollup">
                      <div className="rased-rollup-val">{formatNum(state.resources.totalXrayStaff, lang)}</div>
                      <div className="rased-rollup-lbl">{isAr ? "إجمالي الأشعة" : "Total x-ray"}</div>
                    </div>
                    <div className="rased-rollup">
                      <div className="rased-rollup-val">{formatNum(state.resources.totalInspectionResources, lang)}</div>
                      <div className="rased-rollup-lbl">{isAr ? "موارد التفتيش" : "Inspection"}</div>
                    </div>
                  </div>
                  <LaneAllocationList lanes={state.resources.laneAllocations} lang={lang} />
                </>
              )}
            </section>
          </>
        )}

      </div>

      {/* BOTTOM SEGMENT TAB BAR (Flightradar-style) */}
      <nav className="rased-panel-tabbar" dir={isAr ? "rtl" : "ltr"} aria-label={isAr ? "عرض" : "View"}>
        {/* The "عام" (general) tab is only shown on the Day view; Week/Month show
            just the four directional segments (قدوم/مغادرة/استيراد/تصدير). */}
        {segments
          .filter((s) => s.key !== "general" || timeframe === "day")
          .map((s) => {
          const isActive = segment === s.key;
          // Tint the active tab with its direction colour so the active
          // segment, the chart's predicted line, and the day-details summary
          // card all match.
          const grp = s.key === "general" ? 0 : segmentToGroup(s.key);
          const tint = grp ? colorForGroup(grp) : undefined;
          return (
            <button
              key={s.key}
              type="button"
              className={`rased-panel-tabbar-btn ${isActive ? "is-active" : ""}`}
              onClick={() => onSegmentChange(s.key)}
              title={isAr ? s.ar : s.en}
              style={isActive && tint ? { color: tint } : undefined}
            >
              {s.icon}
              <span className="rased-panel-tabbar-lbl">{isAr ? s.ar : s.en}</span>
            </button>
          );
        })}
      </nav>
    </aside>
  );
}
