"use client";

import { useEffect, useMemo, useState } from "react";
import type { PortSeed } from "../data/ports";
import type {
  CongestionFilter,
  DateRange,
  PanelSegment,
  PortTrafficSnapshot,
  Timeframe,
} from "../types";
import { usePortForecast } from "../hooks/usePortForecast";
import { trafficGroupFromSegment, trafficGroupLabel, type TrafficGroup } from "../lib/trafficFilters";
import { PortNameWithFlag } from "../lib/portFlags";
import { formatNum } from "../lib/format";
import { ForecastMiniChart } from "./ForecastMiniChart";
import { HourlyForecastChart } from "./HourlyForecastChart";
import { QmoResourceTable } from "./QmoResourceTable";
import { UpcomingPeakAlerts } from "./UpcomingPeakAlerts";
import { InfluencingEventsPanel } from "./InfluencingEventsPanel";
import { RasedMap } from "./RasedMap";
import { fetchQmoResourceBoard, type QmoResourceBoardResponse } from "@/lib/api/rased-api";

interface Props {
  port: PortSeed;
  ports: PortSeed[];
  snapshots: PortTrafficSnapshot[];
  timeframe: Timeframe;
  selectedDate: string;
  segment: PanelSegment;
  passengerDirection: 1 | 2;
  cargoDirection: 3 | 4;
  dateRange: DateRange | null;
  congestionFilter: CongestionFilter;
  shellTheme: "dark" | "light";
  lang: "ar" | "en";
  /** Day shown in the secondary chart (week/month) — owned by the page, kept
      separate from the global timeframe. */
  selectedDrilldownDate: string;
  onDrilldownDateChange: (date: string) => void;
  rightColumnCollapsed: boolean;
  onToggleRightColumn: () => void;
  onBackToMap: () => void;
}

function dayDateLabel(date: string, lang: "ar" | "en"): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString(
    lang === "ar" ? "ar-SA-u-ca-gregory-nu-latn" : "en-US",
    { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" },
  );
}

/* ── Compact QMO readiness strip (left column header) ─────────────────────── */
function StatBar({ label, current, needed, lang }: {
  label: string; current?: number | null; needed?: number | null; lang: "ar" | "en";
}) {
  const cur = typeof current === "number" ? current : null;
  const need = typeof needed === "number" ? needed : null;
  const pct = cur != null && need != null && need > 0 ? Math.min(100, Math.round((cur / need) * 100)) : null;
  const short = pct != null && pct < 100;
  return (
    <div className="rased-gmo-stat">
      <div className="rased-gmo-stat-top">
        <span className="rased-gmo-stat-lbl">{label}</span>
        <span className="rased-gmo-stat-val">
          {cur != null ? formatNum(cur, lang) : "—"}
          {need != null ? <span className="rased-gmo-stat-need"> / {formatNum(need, lang)}</span> : null}
        </span>
      </div>
      <div className="rased-gmo-stat-track">
        <span className={`rased-gmo-stat-fill ${short ? "is-short" : "is-ok"}`} style={{ width: `${pct ?? 0}%` }} />
      </div>
    </div>
  );
}

function ResourceReadinessStrip({ portCd, date, lang }: { portCd: number; date: string; lang: "ar" | "en" }) {
  const isAr = lang === "ar";
  const [board, setBoard] = useState<QmoResourceBoardResponse | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "missing">("loading");

  useEffect(() => {
    let cancelled = false;
    setState("loading");
    setBoard(null);
    if (!Number.isFinite(portCd)) { setState("missing"); return; }
    fetchQmoResourceBoard({ port_cd: portCd, date })
      .then((b) => {
        if (cancelled) return;
        setBoard(b);
        setState(b.hasQmoData ? "ready" : "missing");
      })
      .catch(() => { if (!cancelled) setState("missing"); });
    return () => { cancelled = true; };
  }, [portCd, date]);

  if (state === "loading") {
    return <div className="rased-gmo-strip is-loading">{isAr ? "جارٍ تحميل الموارد…" : "Loading resources…"}</div>;
  }
  if (state === "missing" || !board) {
    return (
      <div className="rased-gmo-strip is-missing">
        {isAr ? "لا تتوفر بيانات موارد لهذا اليوم" : "No resource data for this day"}
      </div>
    );
  }

  const util = typeof board.utilizationPct === "number" ? Math.max(0, Math.min(100, Math.round(board.utilizationPct))) : null;
  const wait = typeof board.waitP90Min === "number" ? Math.round(board.waitP90Min) : null;

  return (
    <div className="rased-gmo-strip">
      {util != null ? (
        <div className="rased-gmo-util">
          <div className="rased-gmo-util-top">
            <span>{isAr ? "نسبة استخدام المسارات" : "Lane utilization"}</span>
            <strong>{util}%</strong>
          </div>
          <div className="rased-gmo-util-track">
            <span
              className={`rased-gmo-util-fill ${util >= 90 ? "is-high" : util >= 70 ? "is-mid" : "is-low"}`}
              style={{ width: `${util}%` }}
            />
          </div>
        </div>
      ) : null}

      <div className="rased-gmo-stats">
        <StatBar label={isAr ? "المسارات" : "Lanes"} current={board.currentLanes} needed={board.neededLanes} lang={lang} />
        <StatBar label={isAr ? "الموظفون" : "Staff"} current={board.currentEmployees} needed={board.neededEmployees} lang={lang} />
      </div>

      {wait != null ? (
        <div className="rased-gmo-wait">
          <span>{isAr ? "زمن الانتظار المتوقّع" : "Est. wait"}</span>
          <strong>{isAr ? `${wait} دقيقة` : `${wait} min`}</strong>
        </div>
      ) : null}
    </div>
  );
}

export function RasedDashboard({
  port,
  ports,
  snapshots,
  timeframe,
  selectedDate,
  segment,
  passengerDirection,
  cargoDirection,
  dateRange,
  congestionFilter,
  shellTheme,
  lang,
  selectedDrilldownDate,
  onDrilldownDateChange,
  rightColumnCollapsed,
  onToggleRightColumn,
  onBackToMap,
}: Props) {
  void cargoDirection;
  const isAr = lang === "ar";
  const isDay = timeframe === "day";
  const portCdNum = parseInt(port.portCd, 10);
  const activeGroup = trafficGroupFromSegment(segment, passengerDirection) as TrafficGroup;
  const region = isAr ? port.regionHint : port.regionHintEn;

  const { mergedSeries, windowSeries, chartEventsByDate, forecastLoading, hasPredictions } =
    usePortForecast({ port, timeframe, dateRange });

  // Windowed series for the main week/month chart (active flow only).
  const windowed = useMemo(() => {
    if (isDay) return [];
    return windowSeries(mergedSeries([activeGroup]));
  }, [isDay, windowSeries, mergedSeries, activeGroup]);

  // Event window for the right column — match the visible chart window so the
  // events listed are the ones that could explain the curve on screen.
  const eventWindow = useMemo(() => {
    if (isDay) return { date: selectedDate };
    if (windowed.length > 0) {
      return { dateFrom: windowed[0].date, dateTo: windowed[windowed.length - 1].date };
    }
    if (dateRange?.from) return { dateFrom: dateRange.from, dateTo: dateRange.to || dateRange.from };
    return { dateFrom: selectedDate, dateTo: selectedDate };
  }, [isDay, windowed, dateRange?.from, dateRange?.to, selectedDate]);

  const metric: "passengers" | "trucks" = activeGroup <= 2 ? "passengers" : "trucks";
  const contextLabel = `${dayDateLabel(isDay ? selectedDate : selectedDrilldownDate, lang)} · ${trafficGroupLabel(activeGroup, lang)}`;
  const dayContextLabel = `${dayDateLabel(selectedDate, lang)} · ${trafficGroupLabel(activeGroup, lang)}`;

  const noData = !forecastLoading && !hasPredictions;

  return (
    <div className={`rased-dashboard ${isAr ? "is-ar" : "is-en"}`} dir={isAr ? "rtl" : "ltr"}>
      {/* Top bar: back to map + port context + right-column collapse */}
      <header className="rased-dash-topbar">
        <button type="button" className="rased-dash-back" onClick={onBackToMap}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d={isAr ? "M5 12h14M13 6l6 6-6 6" : "M19 12H5M11 18l-6-6 6-6"} />
          </svg>
          <span>{isAr ? "العودة للخريطة" : "Back to map"}</span>
        </button>

        <div className="rased-dash-port">
          <span className="rased-dash-port-eyebrow">
            {isAr ? `منفذ #${port.portCd}` : `Port #${port.portCd}`}
            <span className="rased-dash-port-region"> · {region}</span>
          </span>
          <h2 className="rased-dash-port-name">
            <PortNameWithFlag port={port} lang={lang} />
          </h2>
        </div>

        <button
          type="button"
          className="rased-dash-collapse"
          onClick={onToggleRightColumn}
          title={
            rightColumnCollapsed
              ? (isAr ? "إظهار التنبيهات والأحداث" : "Show alerts & events")
              : (isAr ? "إخفاء التنبيهات والأحداث" : "Hide alerts & events")
          }
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <rect x="3" y="4" width="18" height="16" rx="2" />
            <path d="M15 4v16" />
          </svg>
          <span>
            {rightColumnCollapsed
              ? (isAr ? "إظهار اللوحة الجانبية" : "Show side panel")
              : (isAr ? "إخفاء اللوحة الجانبية" : "Hide side panel")}
          </span>
        </button>
      </header>

      {/* The grid itself is dir="ltr" so the columns stay PHYSICALLY fixed
          (Left=resources, Center=charts/map, Right=alerts/events) in both
          languages. Each column re-asserts its own text direction below so
          Arabic content still reads RTL inside its physical column. */}
      <div className={`rased-dashboard-grid ${rightColumnCollapsed ? "is-context-collapsed" : ""}`} dir="ltr">
        {/* LEFT — GMO / resources */}
        <aside className="rased-dash-gmo" dir={isAr ? "rtl" : "ltr"}>
          <div className="rased-dash-col-head">
            <h3>{isAr ? "موارد المنفذ" : "Port resources"}</h3>
            <span className="rased-dash-col-sub">{trafficGroupLabel(activeGroup, lang)}</span>
          </div>
          <ResourceReadinessStrip portCd={portCdNum} date={selectedDate} lang={lang} />
          <div className="rased-dash-gmo-table">
            <QmoResourceTable
              portCd={portCdNum}
              selectedDate={selectedDate}
              activeGroup={activeGroup}
              lang={lang}
            />
          </div>
        </aside>

        {/* CENTER — main graph + (map | secondary graph) */}
        <section className="rased-dash-center" dir={isAr ? "rtl" : "ltr"}>
          <div className="rased-dash-main">
            {noData ? (
              <div className="rased-dual-empty">
                {isAr ? "لا تتوفر توقعات يومية لهذا المنفذ" : "No daily predictions available for this port"}
              </div>
            ) : isDay ? (
              <HourlyForecastChart
                portCd={portCdNum}
                group={activeGroup}
                date={selectedDate}
                lang={lang}
                mode={shellTheme}
              />
            ) : forecastLoading ? (
              <div className="rased-dual-empty">{isAr ? "جارٍ التحميل…" : "Loading…"}</div>
            ) : windowed.length === 0 ? (
              <div className="rased-dual-empty">{isAr ? "لا توجد بيانات مرفوعة لهذا القسم" : "No uploaded data for this segment"}</div>
            ) : (
              <ForecastMiniChart
                series={windowed}
                lang={lang}
                metric={metric}
                period={timeframe === "month" ? "month" : "week"}
                eventsByDate={chartEventsByDate}
                mode={shellTheme}
                onPointClick={onDrilldownDateChange}
              />
            )}
          </div>

          <div className={`rased-dash-secondary ${isDay ? "is-map" : "is-chart"}`}>
            {isDay ? (
              <>
                <div className="rased-dash-map-context">
                  <span className="rased-dash-map-context-dot" aria-hidden />
                  <span>{dayContextLabel}</span>
                </div>
                <div className="rased-dash-map-host">
                  <RasedMap
                    ports={ports}
                    snapshots={snapshots}
                    selectedPortCd={port.portCd}
                    onPortSelect={() => {}}
                    congestionFilter={congestionFilter}
                    themeOverride={shellTheme}
                    interactionMode="focus"
                  />
                </div>
              </>
            ) : (
              <>
                <div className="rased-dash-secondary-head">
                  <span className="rased-dash-secondary-eyebrow">
                    {isAr ? "تفصيل اليوم المحدد" : "Selected day detail"}
                  </span>
                  <span className="rased-dash-secondary-day">{contextLabel}</span>
                </div>
                <div className="rased-dash-secondary-chart">
                  <HourlyForecastChart
                    portCd={portCdNum}
                    group={activeGroup}
                    date={selectedDrilldownDate}
                    lang={lang}
                    mode={shellTheme}
                  />
                </div>
              </>
            )}
          </div>
        </section>

        {/* RIGHT — alerts (day) + influencing events (always) */}
        {!rightColumnCollapsed && (
          <aside className="rased-dash-context" dir={isAr ? "rtl" : "ltr"}>
            {isDay && (
              <UpcomingPeakAlerts
                portCd={portCdNum}
                date={selectedDate}
                lang={lang}
                activeGroup={activeGroup}
                showDetailsAction={false}
                onInspectPeak={(d) => onDrilldownDateChange(d)}
              />
            )}
            <InfluencingEventsPanel
              portCd={portCdNum}
              lang={lang}
              date={eventWindow.date}
              dateFrom={eventWindow.dateFrom}
              dateTo={eventWindow.dateTo}
            />
          </aside>
        )}
      </div>
    </div>
  );
}
