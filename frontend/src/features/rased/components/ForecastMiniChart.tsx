"use client";

import { useState } from "react";
import type { EventInfo } from "@/lib/api/rased-api";
import type { ForecastSeriesPoint } from "../types";
import { formatNum } from "../lib/format";
import { eventSummary } from "../lib/eventLabels";
import { selectPeakEventAnnotations } from "../lib/peaks";

interface Props {
  series: ForecastSeriesPoint[];
  lang: "ar" | "en";
  compact?: boolean;
  metric?: "vehicles" | "passengers" | "trucks";
  accent?: string;
  eventsByDate?: Map<string, EventInfo[]>;
  showTodayMarker?: boolean;
  /** Called with the YYYY-MM-DD date when the user clicks a point on the chart. */
  onPointClick?: (date: string) => void;
}

const AR_WEEKDAY = ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];
const EN_WEEKDAY = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

function axisDateLabel(date: string, isAr: boolean, withTodayPrefix = false): string {
  const d = new Date(`${date}T00:00:00Z`);
  const day = isAr ? AR_WEEKDAY[d.getUTCDay()] : EN_WEEKDAY[d.getUTCDay()];
  const dayMonth = d.toLocaleDateString(isAr ? "ar-SA-u-ca-gregory-nu-latn" : "en-US", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });
  const label = isAr ? `${day} ${dayMonth}` : `${day}, ${dayMonth}`;
  if (!withTodayPrefix) return label;
  return isAr ? `اليوم: ${label}` : `Today: ${label}`;
}

export function ForecastMiniChart({ series, lang, compact, metric = "vehicles", accent = "#F08C3A", eventsByDate, showTodayMarker = true, onPointClick }: Props) {
  const isAr = lang === "ar";
  if (!series.length) return null;

  const pickPredicted = (s: ForecastSeriesPoint): number =>
    metric === "passengers" ? s.predictedPassengers
      : metric === "trucks" ? s.predictedTrucks
      : s.predictedVehicles;

  const pickActual = (s: ForecastSeriesPoint): number | null => {
    if (s.actualVehicles == null) return null;
    // For historical dates that pre-date the forecast horizon, predictedVehicles
    // can be 0 (no prediction available for that date). The legacy scaling
    // `actual × pickPredicted / base` would collapse those to 0 and flatten the
    // Actual line. Return the raw actual instead — the merge already projects
    // it onto the requested metric column.
    const base = s.predictedVehicles;
    if (!base || base <= 0) return s.actualVehicles;
    const pred = pickPredicted(s);
    if (pred === base) return s.actualVehicles;
    return s.actualVehicles * (pred / base);
  };

  const today = new Date().toISOString().slice(0, 10);
  const todayIdx = series.findIndex((s) => s.isToday || s.date === today);

  if (compact) {
    return <CompactSparkline series={series} getValue={pickPredicted} accent={accent} todayIdx={todayIdx} />;
  }

  return (
    <MergedChart
      series={series}
      pickPredicted={pickPredicted}
      pickActual={pickActual}
      accent={accent}
      todayIdx={todayIdx}
      isAr={isAr}
      lang={lang}
      eventsByDate={eventsByDate}
      showTodayMarker={showTodayMarker}
      onPointClick={onPointClick}
    />
  );
}

/* ── Single merged chart with actual + predicted overlaid ─────────────────── */
function MergedChart({
  series, pickPredicted, pickActual, accent, todayIdx, isAr, lang, eventsByDate, showTodayMarker, onPointClick,
}: {
  series: ForecastSeriesPoint[];
  pickPredicted: (s: ForecastSeriesPoint) => number;
  pickActual: (s: ForecastSeriesPoint) => number | null;
  accent: string;
  todayIdx: number;
  isAr: boolean;
  lang: "ar" | "en";
  eventsByDate?: Map<string, EventInfo[]>;
  showTodayMarker: boolean;
  onPointClick?: (date: string) => void;
}) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  // YoY comparison is opt-in to keep the chart uncluttered. The chip in the
  // legend acts as the toggle and only appears when last-year data is
  // available for the current window.
  const [showPrev, setShowPrev] = useState(false);
  const W = 320; const H = 90; const padX = 6; const padY = 10;

  // Treat 0 (or absent) as "no prediction for this date" — the merged series
  // sets predictedVehicles=0 when a date is actuals-only, and we don't want
  // that to draw a flat line at the chart baseline.
  const predVals = series.map((s) => {
    const v = pickPredicted(s);
    return v > 0 ? v : null;
  });
  const actVals = series.map(pickActual);
  const prevVals = series.map((s) => (s.prevYearActual != null && s.prevYearActual > 0) ? s.prevYearActual : null);
  const hasPrevYear = prevVals.some((v) => v != null);
  const allNums = [
    ...predVals.filter((v): v is number => v != null),
    ...actVals.filter((v): v is number => v != null),
    ...prevVals.filter((v): v is number => v != null),
  ];
  const max = Math.max(1, ...allNums);

  const xAt = (i: number) => padX + (i / Math.max(1, series.length - 1)) * (W - padX * 2);
  const yAt = (v: number) => padY + (1 - v / max) * (H - padY * 2);

  // Predicted: dashed orange — breaks where null (no prediction available)
  const predSegs: string[] = [];
  let predCur: string[] = [];
  let firstPredIdx = -1;
  let lastPredIdx = -1;
  predVals.forEach((v, i) => {
    if (v == null) {
      if (predCur.length > 1) predSegs.push(`M ${predCur.join(" L ")}`);
      predCur = [];
    } else {
      if (firstPredIdx < 0) firstPredIdx = i;
      lastPredIdx = i;
      predCur.push(`${xAt(i).toFixed(1)},${yAt(v).toFixed(1)}`);
    }
  });
  if (predCur.length > 1) predSegs.push(`M ${predCur.join(" L ")}`);
  const predPath = predSegs.join(" ");
  // Area fill spans only the prediction range (not the whole chart width).
  const predAreaPath = predPath && firstPredIdx >= 0 && lastPredIdx > firstPredIdx
    ? `${predPath} L ${xAt(lastPredIdx).toFixed(1)},${(H - padY).toFixed(1)} L ${xAt(firstPredIdx).toFixed(1)},${(H - padY).toFixed(1)} Z`
    : "";

  // Actual: solid teal — breaks where null
  const actSegs: string[] = [];
  let cur: string[] = [];
  actVals.forEach((v, i) => {
    if (v == null) { if (cur.length > 1) actSegs.push(`M ${cur.join(" L ")}`); cur = []; }
    else cur.push(`${xAt(i).toFixed(1)},${yAt(v).toFixed(1)}`);
  });
  if (cur.length > 1) actSegs.push(`M ${cur.join(" L ")}`);
  const actPath = actSegs.join(" ");

  // Year-over-year ghost line: same calendar day a year ago. Subtle slate
  // grey so it sits behind the current curves without competing with them.
  const prevSegs: string[] = [];
  let prevCur: string[] = [];
  prevVals.forEach((v, i) => {
    if (v == null) { if (prevCur.length > 1) prevSegs.push(`M ${prevCur.join(" L ")}`); prevCur = []; }
    else prevCur.push(`${xAt(i).toFixed(1)},${yAt(v).toFixed(1)}`);
  });
  if (prevCur.length > 1) prevSegs.push(`M ${prevCur.join(" L ")}`);
  const prevPath = prevSegs.join(" ");

  const hasActual = actVals.some((v) => v != null);
  const todayKey = new Date().toISOString().slice(0, 10);
  // Only show events that actually explain an upcoming peak: at most 3 events,
  // one per top peak window (same day, else the day before). No all-event dots.
  const eventMarkers = selectPeakEventAnnotations(series, predVals, eventsByDate, 3)
    .map((ann) => {
      const markerValue = actVals[ann.index] ?? predVals[ann.index] ?? prevVals[ann.index];
      if (markerValue == null) return null;
      return {
        point: series[ann.index],
        index: ann.index,
        events: [ann.event],
        y: yAt(markerValue),
        isPast: ann.date < todayKey,
      };
    })
    .filter((item): item is NonNullable<typeof item> => item != null);
  const hasEvents = eventMarkers.length > 0;

  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (!rect.width) return;
    setHoverIdx(Math.round(Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)) * (series.length - 1)));
  };

  const hovered = hoverIdx != null ? series[hoverIdx] : null;
  const hovPredRaw = hovered ? pickPredicted(hovered) : null;
  const hovPred = hovPredRaw != null && hovPredRaw > 0 ? hovPredRaw : null;
  const hovAct = hovered ? pickActual(hovered) : null;
  const hovPrev = (hovered && hovered.prevYearActual != null && hovered.prevYearActual > 0)
    ? hovered.prevYearActual : null;
  const hoverEvents = hovered ? (eventsByDate?.get(hovered.date) ?? []) : [];
  const hovDow = hovered ? new Date(hovered.date + "T00:00:00Z").getUTCDay() : 0;
  const hovDay = hovered ? (isAr ? AR_WEEKDAY[hovDow] : EN_WEEKDAY[hovDow]) : "";
  const hovDate = hovered
    ? new Date(hovered.date + "T00:00:00Z").toLocaleDateString(
        isAr ? "ar-SA-u-ca-gregory-nu-latn" : "en-US",
        { month: "short", day: "numeric", year: "numeric" }
      )
    : "";
  const hoverPct = hoverIdx != null ? (hoverIdx / Math.max(1, series.length - 1)) * 100 : 0;

  // Always-on readout: defaults to TODAY (the first future point) and follows the
  // hovered/selected point. Actual + difference appear only when the point really
  // has an actual reading (i.e. today) — never fabricated for future days.
  const selIdx = hoverIdx != null ? hoverIdx : (todayIdx >= 0 ? todayIdx : 0);
  const selPoint = series[selIdx];
  const selPredRaw = selPoint ? pickPredicted(selPoint) : null;
  const selPred = selPredRaw != null && selPredRaw > 0 ? selPredRaw : null;
  const selAct = selPoint ? pickActual(selPoint) : null;
  const selPrev = (selPoint && selPoint.prevYearActual != null && selPoint.prevYearActual > 0)
    ? selPoint.prevYearActual : null;
  const selDiff = (selAct != null && selPred != null) ? Math.round(selAct - selPred) : null;
  const selIsToday = selPoint ? (selPoint.isToday || selPoint.date === todayKey) : false;
  const selDow = selPoint ? new Date(selPoint.date + "T00:00:00Z").getUTCDay() : 0;
  const selDay = selPoint ? (isAr ? AR_WEEKDAY[selDow] : EN_WEEKDAY[selDow]) : "";
  const selDate = selPoint
    ? new Date(selPoint.date + "T00:00:00Z").toLocaleDateString(
        isAr ? "ar-SA-u-ca-gregory-nu-latn" : "en-US",
        { month: "short", day: "numeric" }
      )
    : "";

  return (
    <div className="rased-merged-chart">
      {/* Header: always-on readout (direct values replace the static legend) +
          minimal controls (events hint, last-year toggle). */}
      <div className="rased-merged-header">
        <div className="rased-merged-readout">
          <span className="rased-merged-readout-when">
            {selIsToday ? (isAr ? "اليوم" : "Today") : `${selDay}`} · {selDate}
          </span>
          <div className="rased-merged-hover-vals">
            <span className="rased-merged-hv" style={{ color: accent }}>
              <i className="rased-merged-hv-mark is-dash" style={{ borderColor: accent }} />
              <em>{isAr ? "المتوقع" : "Expected"}</em>
              <b>{selPred != null ? formatNum(selPred, lang) : "—"}</b>
            </span>
            {selAct != null && (
              <span className="rased-merged-hv" style={{ color: "#4FBBBD" }}>
                <i className="rased-merged-hv-mark" style={{ background: "#4FBBBD" }} />
                <em>{isAr ? "الفعلي اليوم" : "Actual today"}</em>
                <b>{formatNum(selAct, lang)}</b>
              </span>
            )}
            {selDiff != null && (
              <span className="rased-merged-hv" style={{ color: "#cdd6e6" }}>
                <em>{isAr ? "الفرق" : "Diff"}</em>
                <b>{`${selDiff >= 0 ? "+" : ""}${formatNum(selDiff, lang)}`}</b>
              </span>
            )}
            {showPrev && selPrev != null && (
              <span className="rased-merged-hv" style={{ color: "#9bb5cc" }}>
                <i className="rased-merged-hv-mark" style={{ background: "#9bb5cc" }} />
                <em>{isAr ? "العام الماضي" : "Last year"}</em>
                <b>{formatNum(selPrev, lang)}</b>
              </span>
            )}
          </div>
        </div>
        <div className="rased-merged-legend">
          {hasEvents && (
            <span>
              <span className="rased-chart-event-dot-inline" />
              {isAr ? "أحداث" : "Events"}
            </span>
          )}
          {hasPrevYear && (
            <button
              type="button"
              className={`rased-merged-legend-toggle ${showPrev ? "is-on" : ""}`}
              onClick={() => setShowPrev((v) => !v)}
              aria-pressed={showPrev ? "true" : "false"}
              title={isAr ? "عرض/إخفاء بيانات العام الماضي" : "Toggle last-year line"}
            >
              <span className="rased-merged-legend-line" style={{ background: "#9bb5cc" }} />
              {isAr ? "العام الماضي" : "Last year"}
            </button>
          )}
        </div>
      </div>

      {/* Chart SVG */}
      <div className="rased-merged-svg-wrap">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          width="100%"
          height={H}
          preserveAspectRatio="none"
          onPointerMove={onMove}
          onPointerLeave={() => setHoverIdx(null)}
          onClick={(e) => {
            if (!onPointClick) return;
            const rect = e.currentTarget.getBoundingClientRect();
            if (!rect.width) return;
            const idx = Math.round(
              Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)) * (series.length - 1)
            );
            const point = series[idx];
            if (point) onPointClick(point.date);
          }}
          style={{ cursor: onPointClick ? "pointer" : "crosshair" }}
          aria-hidden
        >
          {/* Subtle area fill under predicted */}
          {predAreaPath && (
            <path d={predAreaPath} fill={accent} fillOpacity="0.07" />
          )}

          {/* Year-over-year ghost line — opt-in via the legend toggle.
              Drawn first so the current curves sit on top, not the other way. */}
          {showPrev && prevPath && (
            <path
              d={prevPath}
              fill="none"
              stroke="#9bb5cc"
              strokeWidth="1.4"
              strokeOpacity="0.55"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )}

          {/* Predicted line — dashed orange */}
          {predPath && (
            <path
              d={predPath}
              fill="none"
              stroke={accent}
              strokeWidth="1.6"
              strokeDasharray="5 3"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )}

          {/* Actual line — solid teal */}
          {actPath && (
            <path
              d={actPath}
              fill="none"
              stroke="#4FBBBD"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )}

          {/* No-actual hint */}
          {!hasActual && (
            <text x={W / 2} y={H / 2 + 4} textAnchor="middle" fill="#6b8a9a" fontSize="9.5" opacity="0.75">
              {isAr ? "لا توجد بيانات فعلية بعد" : "No actual data yet"}
            </text>
          )}

          {/* Today marker — only when today is NOT the first point (future-only
              charts start at today, so the "اليوم" axis label is the anchor and a
              vertical line at the edge would just be chart junk). */}
          {showTodayMarker && todayIdx > 0 && (
            <line
              x1={xAt(todayIdx)} x2={xAt(todayIdx)}
              y1={padY - 2} y2={H - padY}
              stroke="#FABB33" strokeDasharray="3 3" strokeWidth="1" opacity="0.7"
            />
          )}

          {/* Event days: anchored to the visible curve. Past events are quiet. */}
          {eventMarkers.map(({ point, index, events, y, isPast }) => (
            <g
              key={`${point.date}-${events.length}`}
              className={`rased-chart-event-marker ${isPast ? "is-past" : "is-active"}`}
              aria-hidden
            >
              <circle className="rased-chart-event-ring" cx={xAt(index)} cy={y} r="4.5" />
              <circle className="rased-chart-event-dot" cx={xAt(index)} cy={y} r="2.7" />
            </g>
          ))}

          {/* Hover cursor + dots */}
          {hoverIdx != null && (
            <>
              <line
                x1={xAt(hoverIdx)} x2={xAt(hoverIdx)}
                y1={padY} y2={H - padY}
                stroke="#f4f7fd" strokeWidth="0.6" opacity="0.4"
              />
              {hovPred != null && (
                <circle cx={xAt(hoverIdx)} cy={yAt(hovPred)} r="3" fill={accent} stroke="#04252a" strokeWidth="1" />
              )}
              {hovAct != null && (
                <circle cx={xAt(hoverIdx)} cy={yAt(hovAct)} r="3" fill="#4FBBBD" stroke="#04252a" strokeWidth="1" />
              )}
              {showPrev && hovPrev != null && (
                <circle cx={xAt(hoverIdx)} cy={yAt(hovPrev)} r="2.5" fill="#9bb5cc" stroke="#04252a" strokeWidth="0.8" opacity="0.85" />
              )}
            </>
          )}
        </svg>

        {/* Hover date tooltip — `left` (not insetInlineStart) so RTL doesn't
            mirror the position relative to the visually unmirrored SVG. */}
        {hovered && (
          <div
            className={`rased-dual-tooltip ${hoverPct > 70 ? "flip" : ""}`}
            style={{ left: `${Math.max(4, Math.min(96, hoverPct))}%` }}
          >
            <span className="rased-dual-tip-day">{hovDay}</span>
            <span className="rased-dual-tip-date">{hovDate}</span>
            {hoverEvents.length > 0 && (
              <span className="rased-dual-tip-event">
                <span className={`rased-chart-event-dot-inline ${hovered.date < todayKey ? "is-past" : ""}`} />
                {eventSummary(hoverEvents, lang)}
              </span>
            )}
          </div>
        )}
      </div>

      {/* X-axis labels — future-only series, so the FIRST tick is today (labelled
          "اليوم"); then a midpoint and the end. No duplicate today label. */}
      <div className="rased-mini-chart-axis" dir="ltr">
        <span>{axisDateLabel(series[0].date, isAr, series[0].isToday || todayIdx === 0)}</span>
        {series.length > 2 && (
          <span>{axisDateLabel(series[Math.floor((series.length - 1) / 2)].date, isAr)}</span>
        )}
        {series.length > 1 && (
          <span>{axisDateLabel(series[series.length - 1].date, isAr)}</span>
        )}
      </div>
    </div>
  );
}

/* ── Compact sparkline ───────────────────────────────────────────────────── */
function CompactSparkline({ series, getValue, accent, todayIdx }: {
  series: ForecastSeriesPoint[];
  getValue: (s: ForecastSeriesPoint) => number;
  accent: string;
  todayIdx: number;
}) {
  const W = 320; const H = 44; const padX = 4; const padY = 4;
  const values = series.map(getValue);
  const max = Math.max(...values, 1);
  const xAt = (i: number) => padX + (i / Math.max(1, series.length - 1)) * (W - padX * 2);
  const yAt = (v: number) => padY + (1 - v / max) * (H - padY * 2);
  const pts = values.map((v, i) => `${xAt(i).toFixed(1)},${yAt(v).toFixed(1)}`);
  return (
    <div className="rased-mini-chart is-compact" dir="ltr">
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" height={H} preserveAspectRatio="none" aria-hidden>
        <path d={`M ${pts.join(" L ")}`} fill="none" stroke={accent} strokeWidth={1.4} strokeLinecap="round" strokeDasharray="4 3" />
        {todayIdx >= 0 && <circle cx={xAt(todayIdx)} cy={yAt(values[todayIdx])} r="2.5" fill="#FABB33" />}
      </svg>
    </div>
  );
}
