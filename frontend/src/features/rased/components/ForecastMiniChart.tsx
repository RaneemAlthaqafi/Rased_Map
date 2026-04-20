"use client";

import { useRef, useState } from "react";
import type { ForecastSeriesPoint } from "../types";
import { formatNum } from "../lib/format";

interface Props {
  series: ForecastSeriesPoint[];
  lang: "ar" | "en";
  /** Compact sparkline mode used inside segment cards — no axis labels, no hover. */
  compact?: boolean;
  /** Which metric to pull from the series (defaults to predictedVehicles). */
  metric?: "vehicles" | "passengers" | "trucks";
  /** Dashed/solid stroke color for the predicted line. */
  accent?: string;
}

const AR_WEEKDAY = ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];
const EN_WEEKDAY = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/**
 * Forecast chart — two overlapping lines:
 *   • Actual (solid) for past days with observations
 *   • Predicted (dashed) for today + future
 * A vertical marker highlights "today". Hover any point (non-compact mode) to
 * reveal a tooltip with the day, date, actual and predicted values.
 */
export function ForecastMiniChart({ series, lang, compact, metric = "vehicles", accent = "#7ec8f5" }: Props) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  if (!series.length) return null;
  const w = 320;
  const h = compact ? 44 : 100;
  const padX = 4;
  const padY = compact ? 4 : 10;

  const pick = (s: ForecastSeriesPoint) =>
    metric === "passengers" ? s.predictedPassengers
      : metric === "trucks" ? s.predictedTrucks
      : s.predictedVehicles;
  const pickActual = (s: ForecastSeriesPoint): number | null => {
    if (s.actualVehicles == null) return null;
    const base = s.predictedVehicles || 1;
    const frac = pick(s) / base;
    return s.actualVehicles * frac;
  };

  const values = series.flatMap((s) => [pick(s), pickActual(s) ?? 0]);
  const max = Math.max(...values, 1);
  const range = max || 1;

  const xAt = (i: number) => padX + (i / (series.length - 1)) * (w - padX * 2);
  const yAt = (v: number) => padY + (1 - v / range) * (h - padY * 2);

  const predictedPts = series.map((s, i) => `${xAt(i).toFixed(1)},${yAt(pick(s)).toFixed(1)}`);
  const predictedPath = `M ${predictedPts.join(" L ")}`;
  const areaPath = `M ${xAt(0).toFixed(1)},${yAt(0).toFixed(1)} L ${predictedPts.join(" L ")} L ${xAt(series.length - 1).toFixed(1)},${yAt(0).toFixed(1)} Z`;

  const actualPts: string[] = [];
  series.forEach((s, i) => {
    const a = pickActual(s);
    if (a != null) actualPts.push(`${xAt(i).toFixed(1)},${yAt(a).toFixed(1)}`);
  });
  const actualPath = actualPts.length > 1 ? `M ${actualPts.join(" L ")}` : "";

  const todayIdx = series.findIndex((s) => s.isToday);
  const isAr = lang === "ar";

  // Convert a pointer event's x to the nearest series index.
  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (compact) return;
    const svg = e.currentTarget;
    const rect = svg.getBoundingClientRect();
    if (!rect.width) return;
    const relX = e.clientX - rect.left;
    const frac = Math.max(0, Math.min(1, relX / rect.width));
    const idx = Math.round(frac * (series.length - 1));
    setHoverIdx(idx);
  };
  const onLeave = () => setHoverIdx(null);

  const hovered = hoverIdx != null ? series[hoverIdx] : null;
  const hoveredDow = hovered ? new Date(hovered.date + "T00:00:00Z").getUTCDay() : 0;
  const hoveredDay = hovered ? (isAr ? AR_WEEKDAY[hoveredDow] : EN_WEEKDAY[hoveredDow]) : "";
  const hoveredDate = hovered
    ? new Date(hovered.date + "T00:00:00Z").toLocaleDateString(
        isAr ? "ar-SA-u-ca-gregory" : "en-US",
        { month: "short", day: "numeric", year: "numeric" }
      )
    : "";
  const hoveredActual = hovered ? pickActual(hovered) : null;
  const hoveredPredicted = hovered ? pick(hovered) : null;
  // Position the tooltip inside the chart using percent-based anchoring so
  // it lines up with the hovered sample across any container width.
  const hoverPct = hoverIdx != null ? (hoverIdx / Math.max(1, series.length - 1)) * 100 : 0;
  // Keep the tooltip inside the chart rails — flip to the other side if near edge.
  const tooltipFlip = hoverPct > 72;

  return (
    <div className={`rased-mini-chart ${compact ? "is-compact" : ""}`} dir="ltr" ref={wrapRef}>
      <svg
        viewBox={`0 0 ${w} ${h}`}
        width="100%"
        height={h}
        preserveAspectRatio="none"
        aria-hidden
        onPointerMove={onMove}
        onPointerLeave={onLeave}
        onPointerDown={onMove}
      >
        <defs>
          <linearGradient id="rased-forecast-grad" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="#4FBBBD" stopOpacity="0.35" />
            <stop offset="100%" stopColor="#4FBBBD" stopOpacity="0" />
          </linearGradient>
        </defs>
        <path d={areaPath} fill="url(#rased-forecast-grad)" />
        <path
          d={predictedPath}
          fill="none"
          stroke={accent}
          strokeWidth={compact ? 1.4 : 1.6}
          strokeDasharray="3 3"
          strokeLinecap="round"
          opacity="0.95"
        />
        {actualPath && (
          <path
            d={actualPath}
            fill="none"
            stroke="#4FBBBD"
            strokeWidth="2"
            strokeLinecap="round"
          />
        )}
        {todayIdx >= 0 && (
          <>
            <line
              x1={xAt(todayIdx)}
              x2={xAt(todayIdx)}
              y1={Math.max(0, padY - 2)}
              y2={h - padY}
              stroke="#FABB33"
              strokeDasharray="3 3"
              strokeWidth="1"
              opacity="0.8"
            />
            <circle cx={xAt(todayIdx)} cy={yAt(pick(series[todayIdx]))} r={compact ? 2.5 : 3.5} fill="#FABB33" />
          </>
        )}

        {/* Hover cursor + point dot */}
        {!compact && hoverIdx != null && (
          <>
            <line
              x1={xAt(hoverIdx)}
              x2={xAt(hoverIdx)}
              y1={padY}
              y2={h - padY}
              stroke="#f4f7fd"
              strokeWidth="0.8"
              opacity="0.5"
            />
            {hoveredActual != null && (
              <circle cx={xAt(hoverIdx)} cy={yAt(hoveredActual)} r="3" fill="#4FBBBD" stroke="#0b3840" strokeWidth="1" />
            )}
            <circle cx={xAt(hoverIdx)} cy={yAt(pick(series[hoverIdx]))} r="3" fill={accent} stroke="#0b3840" strokeWidth="1" />
          </>
        )}
      </svg>

      {/* Interactive tooltip */}
      {!compact && hovered && (
        <div
          className={`rased-mini-chart-tooltip ${tooltipFlip ? "flip" : ""}`}
          style={{ insetInlineStart: `${Math.max(4, Math.min(96, hoverPct))}%` }}
        >
          <div className="rased-mini-chart-tip-day">
            {hoveredDay} · {hoveredDate}
            {hovered.isToday && <span className="rased-mini-chart-tip-badge">{isAr ? "اليوم" : "Today"}</span>}
          </div>
          <div className="rased-mini-chart-tip-metrics">
            {hoveredActual != null && (
              <div className="rased-mini-chart-tip-row">
                <span className="rased-mini-chart-tip-dot" style={{ background: "#4FBBBD" }} />
                <span className="rased-mini-chart-tip-lbl">{isAr ? "الفعلي" : "Actual"}</span>
                <span className="rased-mini-chart-tip-val">{formatNum(hoveredActual, lang)}</span>
              </div>
            )}
            <div className="rased-mini-chart-tip-row">
              <span className="rased-mini-chart-tip-dot" style={{ background: accent, opacity: 0.85 }} />
              <span className="rased-mini-chart-tip-lbl">{isAr ? "التنبؤ" : "Predicted"}</span>
              <span className="rased-mini-chart-tip-val">{formatNum(hoveredPredicted ?? 0, lang)}</span>
            </div>
          </div>
        </div>
      )}

      {!compact && (
        <div className="rased-mini-chart-axis">
          <span>{isAr ? "−١٠ يوم" : "−10d"}</span>
          <span>{isAr ? "اليوم" : "Today"}</span>
          <span>{isAr ? "+٢٠ يوم" : "+20d"}</span>
        </div>
      )}
    </div>
  );
}
