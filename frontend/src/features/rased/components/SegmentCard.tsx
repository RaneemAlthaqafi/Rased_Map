"use client";

import { useState, type ReactElement } from "react";
import type { ForecastSeriesPoint } from "../types";
import { formatCompact, formatNum } from "../lib/format";

interface Props {
  series: ForecastSeriesPoint[];
  lang: "ar" | "en";
  metric: "passengers" | "trucks";
  accent: string;
  icon: ReactElement;
  label: string;
  active: boolean;
  onClick: () => void;
}

const AR_SHORT_DAY = ["أحد", "إثن", "ثلا", "أرب", "خمي", "جمع", "سبت"];
const EN_SHORT_DAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/**
 * Clear, interactive segment card:
 *   • Big 7-day forecast total + trend vs. prior week.
 *   • 7 vertical bars (one per day) with today highlighted.
 *   • Hover any bar → tooltip showing day, date, and predicted value.
 *   • Day-of-week letter under each bar so the axis is always readable.
 */
export function SegmentCard({
  series,
  lang,
  metric,
  accent,
  icon,
  label,
  active,
  onClick,
}: Props) {
  const pick = (s: ForecastSeriesPoint) =>
    metric === "trucks" ? s.predictedTrucks : s.predictedPassengers;

  const todayIdx = Math.max(0, series.findIndex((s) => s.isToday));
  const forecast = series.slice(todayIdx, todayIdx + 7);
  const prior = series.slice(Math.max(0, todayIdx - 7), todayIdx);

  const forecastTotal = forecast.reduce((s, p) => s + pick(p), 0);
  const priorTotal = prior.reduce((s, p) => s + pick(p), 0) || 1;
  const delta = ((forecastTotal - priorTotal) / priorTotal) * 100;
  const trendUp = delta >= 0;

  const max = Math.max(...forecast.map(pick), 1);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const isAr = lang === "ar";

  const hovered = hoverIdx != null ? forecast[hoverIdx] : null;
  const hoveredDow = hovered ? new Date(hovered.date + "T00:00:00Z").getUTCDay() : 0;
  const hoveredDayLabel = hovered
    ? (isAr ? AR_SHORT_DAY[hoveredDow] : EN_SHORT_DAY[hoveredDow])
    : "";
  const hoveredDateLabel = hovered
    ? new Date(hovered.date + "T00:00:00Z").toLocaleDateString(
        isAr ? "ar-SA-u-ca-gregory-nu-latn" : "en-US",
        { month: "short", day: "numeric" }
      )
    : "";

  return (
    <button
      type="button"
      className={`rased-seg-card-v2 ${active ? "is-active" : ""}`}
      onClick={onClick}
      aria-label={label}
      title={label}
    >
      <div className="rased-seg-card-head">
        <span className="rased-seg-card-icon" style={{ color: accent }}>
          {icon}
        </span>
        <span className="rased-seg-card-label">{label}</span>
      </div>

      <div className="rased-seg-card-metric">
        <span className="rased-seg-card-val">{formatCompact(forecastTotal, lang)}</span>
        <span
          className={`rased-seg-card-trend ${trendUp ? "is-up" : "is-down"}`}
          aria-label={`${trendUp ? "+" : ""}${delta.toFixed(0)}%`}
        >
          <svg width="10" height="10" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
            {trendUp
              ? <path d="M5 16l7-9 7 9H5z" />
              : <path d="M5 8l7 9 7-9H5z" />}
          </svg>
          {Math.abs(delta).toFixed(0)}%
        </span>
      </div>

      <div className="rased-seg-card-chart">
        <div className="rased-seg-card-tooltip" aria-live="polite">
          {hovered ? (
            <>
              <span className="rased-seg-card-tip-day">
                {hoveredDayLabel} · {hoveredDateLabel}
              </span>
              <span className="rased-seg-card-tip-val" style={{ color: accent }}>
                {formatNum(pick(hovered), lang)}
              </span>
            </>
          ) : (
            <span className="rased-seg-card-tip-hint">
              {isAr ? "مرّر على يوم للتفاصيل" : "Hover a day for details"}
            </span>
          )}
        </div>

        <div className="rased-seg-card-bars" role="group" aria-label={label}>
          {forecast.map((p, i) => {
            const h = Math.max(8, Math.round((pick(p) / max) * 100));
            const dow = new Date(p.date + "T00:00:00Z").getUTCDay();
            const dayLetter = isAr ? AR_SHORT_DAY[dow] : EN_SHORT_DAY[dow];
            const isToday = i === 0;
            return (
              <div
                key={i}
                className={`rased-seg-card-bar-col ${isToday ? "is-today" : ""} ${hoverIdx === i ? "is-hover" : ""}`}
                onMouseEnter={(e) => { e.stopPropagation(); setHoverIdx(i); }}
                onMouseLeave={() => setHoverIdx(null)}
                onFocus={() => setHoverIdx(i)}
                onBlur={() => setHoverIdx(null)}
                tabIndex={0}
                role="button"
                aria-label={`${dayLetter} ${formatNum(pick(p), lang)}`}
              >
                <span
                  className="rased-seg-card-bar"
                  style={{ height: `${h}%`, background: isToday ? "#FABB33" : accent }}
                />
                <span className={`rased-seg-card-bar-dow ${isToday ? "is-today" : ""}`}>
                  {dayLetter}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      <div className="rased-seg-card-foot">
        {isAr ? "٧ أيام قادمة" : "Next 7 days"}
      </div>
    </button>
  );
}
