"use client";

import { useEffect, useMemo, useState } from "react";
import { useI18n } from "@/lib/i18n/context";
import type { PortSeed } from "../data/ports";
import type {
  DateRange,
  PanelSegment,
  PortOperationalState,
  Timeframe,
} from "../types";
import {
  congestionColor,
  congestionText,
  formatCompact,
  formatDateFull,
  formatNum,
  formatTimeShort,
} from "../lib/format";
import { DailyCardItem } from "./DailyCard";
import { ForecastMiniChart } from "./ForecastMiniChart";
import { ForecastDualChart } from "./ForecastDualChart";
import { SegmentCard } from "./SegmentCard";
import { ShiftCard } from "./ShiftCard";
import { LaneAllocationList } from "./LaneAllocationList";
import { fetchForecast, type ForecastPoint } from "@/lib/api/rased-api";

interface Props {
  port: PortSeed;
  state: PortOperationalState;
  timeframe: Timeframe;
  onTimeframe: (t: Timeframe) => void;
  selectedDate: string;
  onSelectDate: (d: string) => void;
  segment: PanelSegment;
  onSegmentChange: (s: PanelSegment) => void;
  dateRange: DateRange | null;
  /** Deselect port + fit map to the whole country. */
  onResetView: () => void;
  onClose: () => void;
}

type View = "list" | "day";

/**
 * Panel header KPIs vary by segment. We derive them on the fly from the
 * live snapshot so switching segments instantly refocuses the view.
 */
function kpisForSegment(
  segment: PanelSegment,
  snap: PortOperationalState["snapshot"],
) {
  const inbound = snap.inboundVehicles;
  const outbound = snap.outboundVehicles;
  switch (segment) {
    case "car_out":
      return [
        { key: "out", val: snap.cars * 0.5 + outbound * 0.5, lblAr: "سيارات ذاهبة", lblEn: "Cars departing" },
        { key: "tot", val: outbound, lblAr: "إجمالي ذهاب", lblEn: "Total departures" },
      ];
    case "car_in":
      return [
        { key: "in", val: snap.cars * 0.5 + inbound * 0.5, lblAr: "سيارات عائدة", lblEn: "Cars returning" },
        { key: "tot", val: inbound, lblAr: "إجمالي عودة", lblEn: "Total returns" },
      ];
    case "truck_out":
      return [
        { key: "out", val: snap.trucks * 0.55, lblAr: "شاحنات ذاهبة", lblEn: "Trucks departing" },
        { key: "tot", val: outbound, lblAr: "إجمالي ذهاب", lblEn: "Total departures" },
      ];
    case "truck_in":
      return [
        { key: "in", val: snap.trucks * 0.45, lblAr: "شاحنات عائدة", lblEn: "Trucks returning" },
        { key: "tot", val: inbound, lblAr: "إجمالي عودة", lblEn: "Total returns" },
      ];
    case "general":
    default:
      return [
        { key: "veh", val: inbound + outbound, lblAr: "مركبة/الساعة", lblEn: "Vehicles / hr" },
        { key: "trv", val: snap.passengers, lblAr: "مسافرون", lblEn: "Passengers" },
        { key: "trk", val: snap.trucks, lblAr: "شاحنات", lblEn: "Cargo" },
      ];
  }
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
  dateRange,
  onResetView,
  onClose,
}: Props) {
  const { lang } = useI18n();
  const isAr = lang === "ar";
  const snap = state.snapshot;
  const c = congestionColor(snap.congestionLevel);
  void _onTimeframe;

  const [view, setView] = useState<View>("list");
  const [showShifts, setShowShifts] = useState(false);
  const [showLanes, setShowLanes] = useState(false);
  // Forecast rows for this port from the backend (empty when offline or no data).
  const [forecastRows, setForecastRows] = useState<ForecastPoint[]>([]);
  useEffect(() => {
    let cancelled = false;
    const portCdNum = parseInt(port.portCd, 10);
    if (!Number.isFinite(portCdNum)) return;
    fetchForecast({ port_cd: portCdNum })
      .then((rows) => { if (!cancelled) setForecastRows(rows); })
      .catch(() => { if (!cancelled) setForecastRows([]); });
    return () => { cancelled = true; };
  }, [port.portCd]);

  const visibleCards = useMemo(() => {
    let days = state.recentDays;
    if (dateRange) {
      days = days.filter((d) => d.date >= dateRange.from && d.date <= dateRange.to);
      // When the user picks an explicit range, show it exactly (oldest→newest).
      return [...days].reverse();
    }
    // No explicit range → show today + upcoming days (forecast window).
    // Week = today + next 6, Month = today + next 29.
    const forwardCount = timeframe === "week" ? 7 : 30;
    const todayIdx = days.findIndex((d) => d.isToday);
    if (todayIdx < 0) return days.slice(-forwardCount).reverse();
    const slice = days.slice(todayIdx, todayIdx + forwardCount);
    // Keep today at the top, future below → already chronological, no reverse.
    return slice;
  }, [state.recentDays, timeframe, dateRange]);

  const selectedCard =
    visibleCards.find((x) => x.date === selectedDate) ??
    visibleCards[0];
  const flowBalance = snap.inboundVehicles + snap.outboundVehicles;
  const inboundPct = flowBalance ? Math.round((snap.inboundVehicles / flowBalance) * 100) : 50;

  const handleDayClick = (date: string) => {
    onSelectDate(date);
    setView("day");
  };
  const goBack = () => setView("list");

  useEffect(() => {
    setView("list");
  }, [port.portCd]);

  const portName = isAr ? port.nameAr : port.nameEn;
  const region = isAr ? port.regionHint : port.regionHintEn;

  const kpis = kpisForSegment(segment, snap);

  // Vehicle silhouettes — direction expressed purely through mirroring.
  // The car faces the same way the truck does (cab on the right = "out").
  // No arrows; the flipped version indicates "in".
  const CarSilhouette = () => (
    <g fill="currentColor" stroke="none">
      {/* body */}
      <path d="M3.4 14c0-.5.3-1 .7-1.2l1-.5 1.2-2.2c.3-.6.9-1 1.6-1h7.2c.7 0 1.3.4 1.6 1l1.2 2.2 1 .5c.4.2.7.7.7 1.2v1.6c0 .3-.3.6-.6.6h-1.1a2 2 0 0 1-3.9 0H8.9a2 2 0 0 1-3.9 0H3.9c-.3 0-.6-.3-.6-.6V14z" />
      {/* windshield hint — leaning forward toward the "front" (right side) */}
      <path d="M7.5 11.5h7l1 1.3H6.5z" fill="rgba(10,18,36,0.35)" />
      {/* wheels */}
      <circle cx="7" cy="16" r="1.25" fill="#04252a" />
      <circle cx="15" cy="16" r="1.25" fill="#04252a" />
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
    icon: JSX.Element;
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
      key: "car_out", ar: "ذهاب · مسافرون", en: "Passengers out",
      icon: (
        <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden>
          <CarSilhouette />
        </svg>
      ),
    },
    {
      key: "car_in", ar: "عودة · مسافرون", en: "Passengers in",
      icon: (
        <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden>
          <g transform="translate(24 0) scale(-1 1)"><CarSilhouette /></g>
        </svg>
      ),
    },
    {
      key: "truck_out", ar: "ذهاب · شحن", en: "Cargo out",
      icon: (
        <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden>
          <g transform="translate(24 0) scale(-1 1)"><TruckSilhouette /></g>
        </svg>
      ),
    },
    {
      key: "truck_in", ar: "عودة · شحن", en: "Cargo in",
      icon: (
        <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden>
          <TruckSilhouette />
        </svg>
      ),
    },
  ];

  return (
    <aside className="rased-panel" dir={isAr ? "rtl" : "ltr"}>
      {/* HEADER */}
      <div className="rased-panel-head">
        <div className="rased-panel-head-top">
          {view === "day" ? (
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
        ) : (
          <>
            <div className="rased-panel-status">
              <span className="rased-panel-chip" style={{ background: c.bg, color: c.fg }}>
                <span className="rased-panel-chip-dot" /> {congestionText(snap.congestionLevel, lang)}
              </span>
              <span className="rased-panel-timestamp">
                {isAr ? "آخر تحديث" : "Updated"} {formatTimeShort(snap.lastUpdatedAt, lang)}
              </span>
            </div>

            {/* KPIs + flow: hidden from header on General (moved under the
                chart in the body). Visible in header for other segments. */}
            {segment !== "general" && (
              <>
                <div className={`rased-panel-kpis rased-panel-kpis-${kpis.length}`}>
                  {kpis.map((k) => (
                    <div key={k.key} className="rased-kpi">
                      <div className="rased-kpi-val">{formatCompact(k.val, lang)}</div>
                      <div className="rased-kpi-lbl">{isAr ? k.lblAr : k.lblEn}</div>
                    </div>
                  ))}
                </div>
                <div className="rased-flow">
                  <div className="rased-flow-lbls">
                    <span>{isAr ? "عودة" : "Return"} {inboundPct}%</span>
                    <span>{isAr ? "ذهاب" : "Departure"} {100 - inboundPct}%</span>
                  </div>
                  <div className="rased-flow-bar">
                    <div className="rased-flow-in" style={{ width: `${inboundPct}%` }} />
                    <div className="rased-flow-out" style={{ width: `${100 - inboundPct}%` }} />
                  </div>
                </div>
              </>
            )}
          </>
        )}
      </div>

      {/* BODY */}
      <div className="rased-panel-body">
        {/* General tab: summary only (header KPIs + flow). Other segments
            show the daily cards list so the user can drill into a day. */}
        {view === "list" && segment !== "general" && (
          <section className="rased-sec">
            <div className="rased-daily-list">
              {visibleCards.map((card) => (
                <DailyCardItem
                  key={card.date}
                  card={card}
                  lang={lang}
                  selected={selectedDate === card.date}
                  onSelect={() => handleDayClick(card.date)}
                />
              ))}
            </div>
          </section>
        )}

        {view === "list" && segment === "general" && (
          <>
            {/* Main forecast — backend data → two stacked charts per group;
                falls back to the built-in mini chart when API has no forecast. */}
            {forecastRows.length > 0 ? (
              <section className="rased-sec">
                <div className="rased-forecast-legend rased-forecast-legend-top">
                  <span><span className="rased-dot rased-dot-actual" /> {isAr ? "الفعلي" : "Actual"}</span>
                  <span><span className="rased-dot rased-dot-predicted" /> {isAr ? "التنبؤ" : "Predicted"}</span>
                  <span><span className="rased-dot rased-dot-today" /> {isAr ? "اليوم" : "Today"}</span>
                </div>
                <ForecastDualChart rows={forecastRows} lang={lang} />
              </section>
            ) : (
              <section className="rased-sec">
                <div className="rased-forecast-legend rased-forecast-legend-top">
                  <span><span className="rased-dot rased-dot-actual" /> {isAr ? "الفعلي" : "Actual"}</span>
                  <span><span className="rased-dot rased-dot-predicted" /> {isAr ? "التنبؤ" : "Predicted"}</span>
                  <span><span className="rased-dot rased-dot-today" /> {isAr ? "اليوم" : "Today"}</span>
                </div>
                <ForecastMiniChart series={state.forecast30d} lang={lang} />
              </section>
            )}

            {/* Live KPIs — moved here so the chart sits on top. */}
            <section className="rased-sec">
              <div className={`rased-panel-kpis rased-panel-kpis-${kpis.length}`}>
                {kpis.map((k) => (
                  <div key={k.key} className="rased-kpi">
                    <div className="rased-kpi-val">{formatCompact(k.val, lang)}</div>
                    <div className="rased-kpi-lbl">{isAr ? k.lblAr : k.lblEn}</div>
                  </div>
                ))}
              </div>
              <div className="rased-flow">
                <div className="rased-flow-lbls">
                  <span>{isAr ? "عودة" : "Return"} {inboundPct}%</span>
                  <span>{isAr ? "ذهاب" : "Departure"} {100 - inboundPct}%</span>
                </div>
                <div className="rased-flow-bar">
                  <div className="rased-flow-in" style={{ width: `${inboundPct}%` }} />
                  <div className="rased-flow-out" style={{ width: `${100 - inboundPct}%` }} />
                </div>
              </div>
            </section>

            {/* Per-segment forecast cards — big number + trend + 7-day bars. */}
            <section className="rased-sec">
              <div className="rased-segment-grid">
                {segments.filter((s) => s.key !== "general").map((s) => {
                  const metric: "passengers" | "trucks" = s.key.startsWith("truck") ? "trucks" : "passengers";
                  const accent = s.key.startsWith("truck") ? "#FABB33" : "#7ec8f5";
                  return (
                    <SegmentCard
                      key={s.key}
                      series={state.forecast30d}
                      lang={lang}
                      metric={metric}
                      accent={accent}
                      icon={s.icon}
                      label={isAr ? s.ar : s.en}
                      active={segment === s.key}
                      onClick={() => onSegmentChange(s.key)}
                    />
                  );
                })}
              </div>
            </section>
          </>
        )}

        {view === "day" && selectedCard && (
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
                <span><span className="rased-dot rased-dot-predicted" /> {isAr ? "التنبؤ" : "Predicted"}</span>
                <span><span className="rased-dot" style={{ background: "#FABB33" }} /> {isAr ? "اليوم" : "Today"}</span>
              </div>
              <ForecastMiniChart series={state.forecast30d} lang={lang} />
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
        {segments.map((s) => (
          <button
            key={s.key}
            type="button"
            className={`rased-panel-tabbar-btn ${segment === s.key ? "is-active" : ""}`}
            onClick={() => onSegmentChange(s.key)}
            title={isAr ? s.ar : s.en}
          >
            {s.icon}
            <span className="rased-panel-tabbar-lbl">{isAr ? s.ar : s.en}</span>
          </button>
        ))}
      </nav>
    </aside>
  );
}
