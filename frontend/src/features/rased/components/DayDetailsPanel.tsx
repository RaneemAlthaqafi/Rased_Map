"use client";

import { useEffect, useMemo, useState } from "react";
import type { ForecastPoint, EventInfo } from "@/lib/api/rased-api";
import { fetchHourlyForecast, fetchEvents, type HourlyForecastPoint } from "@/lib/api/rased-api";
import type { PortSeed } from "../data/ports";
import { formatDateFull, formatNum } from "../lib/format";
import { colorForGroup } from "../lib/colors";
import { RasedLightningChart } from "./charts/RasedLightningChart";
import { CHART_PALETTE } from "./charts/chartTheme";
import { AR, flowUnit, xAxisTitle, yAxisTitle, type FlowType, type MovementType, type RasedChartSeries } from "./charts/chartTypes";
import {
  eventDisplayName,
  eventMetaText,
  translateEventCategory,
  translateEventCountry,
  translateEventType,
} from "../lib/eventLabels";
import { PortNameWithFlag } from "../lib/portFlags";

interface Props {
  port: PortSeed;
  date: string;                    // YYYY-MM-DD
  forecastRows: ForecastPoint[];   // already loaded for the parent port
  /** Which traffic family the user clicked into.
   *  - "passenger": only show قدوم + مغادرة (groups 1 + 2)
   *  - "cargo":     only show استيراد + تصدير (groups 3 + 4)
   *  - "all":       show all four (legacy behaviour) */
  kind?: "passenger" | "cargo" | "all";
  /** The exact chart filter active when the day was opened. */
  activeGroup?: 1 | 2 | 3 | 4 | null;
  chartMode?: "dark" | "light";
  lang: "ar" | "en";
  onOpenResourceDetails?: (date: string) => void;
  onClose: () => void;
}

const AR_DAY = ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];
const EN_DAY = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

type TrafficGroup = 1 | 2 | 3 | 4;

const GROUP_META: Record<TrafficGroup, { ar: string; en: string; accent: string; class: "passenger" | "cargo" }> = {
  1: { ar: "قدوم المسافرين", en: "Passenger Arrival", accent: colorForGroup(1), class: "passenger" },
  2: { ar: "مغادرة المسافرين", en: "Passenger Departure", accent: colorForGroup(2), class: "passenger" },
  3: { ar: "استيراد الشحن", en: "Cargo Import", accent: colorForGroup(3), class: "cargo" },
  4: { ar: "تصدير الشحن", en: "Cargo Export", accent: colorForGroup(4), class: "cargo" },
};

/**
 * Glassmorphic day-details side panel — opens when the user clicks a date in
 * the General-tab chart. Sits on the opposite side of the operational panel
 * and shows that day's complete picture: per-group predicted/actual/CI plus a
 * 24-hour breakdown for each group.
 */
export function DayDetailsPanel({
  port,
  date,
  forecastRows,
  kind = "all",
  activeGroup = null,
  chartMode = "dark",
  lang,
  onOpenResourceDetails,
  onClose,
}: Props) {
  const isAr = lang === "ar";
  const portCdNum = parseInt(port.portCd, 10);

  // Pick the group ids available in this detail panel based on the direction
  // selected in the operational panel. This panel reflects that selection; it
  // does not own another interactive filter.
  const filterGroups = useMemo<ReadonlyArray<TrafficGroup>>(
    () => (
      kind === "passenger" ? [1, 2] :
      kind === "cargo"     ? [3, 4] :
                             [1, 2, 3, 4]
    ),
    [kind],
  );
  const activeVisibleGroup = activeGroup && filterGroups.includes(activeGroup) ? activeGroup : null;
  const visibleGroups: ReadonlyArray<TrafficGroup> = activeVisibleGroup ? [activeVisibleGroup] : filterGroups;

  // Allow ESC to close — small UX detail that adds polish.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  // Events for this exact day — drives the "why is there congestion?" panel.
  const [events, setEvents] = useState<EventInfo[]>([]);
  const [eventsLoading, setEventsLoading] = useState(true);
  useEffect(() => {
    let cancelled = false;
    if (!Number.isFinite(portCdNum)) { setEventsLoading(false); return; }
    setEventsLoading(true);
    fetchEvents({ port_cd: portCdNum, date })
      .then((rs) => { if (!cancelled) { setEvents(rs); setEventsLoading(false); } })
      .catch(() => { if (!cancelled) { setEvents([]); setEventsLoading(false); } });
    return () => { cancelled = true; };
  }, [portCdNum, date]);

  // Slice the forecast rows for this exact date.
  const dayRows = useMemo(
    () => forecastRows.filter((r) => r.date === date),
    [forecastRows, date]
  );
  const dow = new Date(date + "T00:00:00Z").getUTCDay();
  const dayName = isAr ? AR_DAY[dow] : EN_DAY[dow];
  const dateLabel = formatDateFull(date, lang);

  return (
    <aside
      className={`rased-context-panel rased-context-left-panel rased-day-panel-${isAr ? "ar" : "en"}`}
      dir={isAr ? "rtl" : "ltr"}
      role="dialog"
      aria-modal="false"
      aria-label={isAr ? "تفاصيل اليوم" : "Day details"}
    >
      <div className="rased-day-panel-glow" aria-hidden />

      <header className="rased-day-panel-head">
        <div className="rased-day-panel-eyebrow">
          <span>{isAr ? "تفاصيل اليوم" : "Day details"}</span>
          <span aria-hidden>·</span>
          <PortNameWithFlag port={port} lang={lang} className="is-inline" />
        </div>
        <h2 className="rased-day-panel-title">
          <span className="rased-day-panel-day">{dayName}</span>
          <span className="rased-day-panel-date">{dateLabel}</span>
        </h2>
        <button
          type="button"
          className="rased-day-panel-close"
          aria-label={isAr ? "إغلاق" : "Close"}
          onClick={onClose}
        >
          ✕
        </button>
      </header>

      <div className="rased-day-panel-body">
        {/* Events — explains *why* this day spikes (F1, Eid, marathons, etc.) */}
        {!eventsLoading && events.length > 0 && (
          <div className="rased-day-events">
            <div className="rased-day-events-head">
              <span className="rased-day-events-icon" aria-hidden>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="12" cy="12" r="10" />
                  <line x1="12" y1="8" x2="12" y2="12" />
                  <line x1="12" y1="16" x2="12.01" y2="16" />
                </svg>
              </span>
              <span className="rased-day-events-title">
                {isAr ? "أحداث قد تفسّر الازدحام" : "Likely drivers of congestion"}
              </span>
              <span className="rased-day-events-count">{events.length}</span>
            </div>
            <div className="rased-day-events-list">
              {events.map((e, i) => (
                <EventRow key={`${e.country}-${i}`} ev={e} lang={lang} />
              ))}
            </div>
          </div>
        )}

        {/* Visual day picture: one predicted/actual + 24-hour curve per group,
            scoped to the chart the user clicked from. The day details are
            already filtered, so no extra summary text is shown here. */}
        <section className="rased-day-section">
          <div className="rased-day-groups">
            {visibleGroups.map((g) => {
              const meta = GROUP_META[g];
              return (
                <GroupRow
                  key={g}
                  portCd={portCdNum}
                  date={date}
                  group={g}
                  row={dayRows.find((x) => x.group === g)}
                  accent={meta.accent}
                  titleAr={meta.ar}
                  titleEn={meta.en}
                  chartMode={chartMode}
                  lang={lang}
                />
              );
            })}
          </div>
        </section>

      </div>

      {false && onOpenResourceDetails ? (
        <nav
          className="rased-day-panel-nav"
          aria-label={isAr ? "تنقل تفاصيل اليوم" : "Day details navigation"}
        >
          <button
            type="button"
            className="rased-day-panel-nav-action"
            onClick={() => onOpenResourceDetails?.(date)}
          >
            <span className="rased-day-panel-nav-icon" aria-hidden>
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M4 7h16" />
                <path d="M4 12h16" />
                <path d="M4 17h16" />
                <path d="M8 5v14" />
                <path d="M16 5v14" />
              </svg>
            </span>
            <span>
              {isAr ? "تفاصيل الموارد" : "Resource details"}
            </span>
          </button>
        </nav>
      ) : null}
    </aside>
  );
}

/* ── Event row — pretty pill with country + category + name ──────────────── */
function EventRow({ ev, lang }: { ev: EventInfo; lang: "ar" | "en" }) {
  const sev = (ev.type || "").toLowerCase();
  const sevClass =
    sev === "major" ? "is-major" :
    sev === "event" ? "is-event" :
    "is-minor";
  const country = translateEventCountry(ev.country, lang, ev.country_ar);
  const category = translateEventCategory(ev.category, lang, ev.category_ar);
  const type = translateEventType(ev.type, lang, ev.type_ar);
  const meta = eventMetaText(ev, lang);

  return (
    <div className={`rased-day-event ${sevClass}`}>
      <div className="rased-day-event-meta">
        <span className="rased-day-event-country">{country}</span>
        {ev.category && (
          <span className="rased-day-event-cat">{category}</span>
        )}
        {ev.type && (
          <span className={`rased-day-event-sev ${sevClass}`}>
            {type}
          </span>
        )}
      </div>
      <div className="rased-day-event-name" title={meta || undefined}>{eventDisplayName(ev, lang)}</div>
    </div>
  );
}

/* ── Per-group row with inline 24-hour curve ─────────────────────────────── */
function GroupRow({
  portCd, date, group, row, accent, titleAr, titleEn, chartMode, lang,
}: {
  portCd: number;
  date: string;
  group: number;
  row?: ForecastPoint;
  accent: string;
  titleAr: string;
  titleEn: string;
  chartMode: "dark" | "light";
  lang: "ar" | "en";
}) {
  const isAr = lang === "ar";
  const [hourly, setHourly] = useState<HourlyForecastPoint[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    if (!Number.isFinite(portCd)) return;
    fetchHourlyForecast({ port_cd: portCd, group, date })
      .then((rows) => { if (!cancelled) setHourly(rows); })
      .catch(() => { if (!cancelled) setHourly([]); });
    return () => { cancelled = true; };
  }, [portCd, group, date]);

  // Per product spec only hourly *predictions* exist (no hourly actuals), so a
  // single current-movement line is drawn — the same unified chart used in the
  // right panel, so the left rail never drifts visually.
  const flow: FlowType = group <= 2 ? "passengers" : "trucks";
  const movement: MovementType =
    group === 1 ? "arrival" : group === 2 ? "departure" : group === 3 ? "import" : "export";
  const unit = flowUnit(flow, lang);

  const series = useMemo<RasedChartSeries[]>(() => {
    const map = new Map<number, number | null>();
    (hourly ?? []).forEach((r) => map.set(r.hour, r.predicted));
    const points = Array.from({ length: 24 }, (_, h) => ({
      x: h,
      labelAr: `${String(h).padStart(2, "0")}:00`,
      value: map.has(h) ? (map.get(h) ?? null) : null,
      unitAr: unit,
      rawHour: h,
    }));
    return [{ key: "actual", labelAr: isAr ? "الحركة الحالية" : "Current movement", color: CHART_PALETTE.actual, points }];
  }, [hourly, isAr, unit]);

  const hasAny = series[0].points.some((p) => p.value != null);

  return (
    <div className="rased-day-group">
      <div className="rased-day-group-head">
        <span className="rased-day-group-dot" style={{ background: accent }} />
        <span className="rased-day-group-title">{isAr ? titleAr : titleEn}</span>
      </div>

      <div className="rased-day-group-figs">
        <span className="rased-day-group-fig">
          <span className="rased-day-group-fig-key">{isAr ? "متوقّع" : "Expected"}</span>
          <span className="rased-day-group-fig-val" style={{ color: accent }}>
            {row?.predicted != null ? formatNum(Math.round(row.predicted), lang) : "—"}
          </span>
        </span>
        <span className="rased-day-group-fig">
          <span className="rased-day-group-fig-key">{isAr ? "فعلي" : "Actual"}</span>
          <span className="rased-day-group-fig-val">
            {row?.actual != null ? formatNum(Math.round(row.actual), lang) : "—"}
          </span>
        </span>
      </div>

      <div className="rased-day-group-chart">
        {hasAny ? (
          <RasedLightningChart
            period="day"
            flowType={flow}
            movementType={movement}
            titleAr=""
            xAxisTitleAr={xAxisTitle("day", lang)}
            yAxisTitleAr={yAxisTitle(flow, lang)}
            series={series}
            showLastYear={false}
            height={190}
            mode={chartMode}
            lang={lang}
          />
        ) : (
          <span className="rased-day-group-spark-empty">{isAr ? "لا توزيع ساعي" : "No hourly data"}</span>
        )}
      </div>
    </div>
  );
}
