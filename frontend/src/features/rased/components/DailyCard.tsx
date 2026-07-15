"use client";

import type { DailyTrafficCard } from "../types";
import { congestionColor, congestionText, formatCompact } from "../lib/format";

interface Props {
  card: DailyTrafficCard;
  lang: "ar" | "en";
  selected: boolean;
  onSelect: () => void;
}

/**
 * Minimal daily / weekly / monthly card — Flightradar-style compact row.
 * Shows: period label + prediction number (prominent light blue) + congestion dot.
 * Today / future rows are flagged as "Prediction" with a subtle badge.
 */
export function DailyCardItem({ card, lang, selected, onSelect }: Props) {
  const c = congestionColor(card.congestionLevel);
  const unavailable = card.historyUnavailable;
  const isAr = lang === "ar";

  // Period label — either a weekday (day bucket) or a range (week/month bucket).
  const primaryLabel = card.bucket && card.bucket !== "day"
    ? (isAr ? card.weekdayLabel : card.weekdayLabelEn)
    : (isAr ? card.weekdayLabel : card.weekdayLabelEn);

  const secondaryLabel = card.bucket && card.bucket !== "day"
    ? (isAr ? card.bucketLabelAr : card.bucketLabelEn)
    : new Date(card.date + "T00:00:00Z").toLocaleDateString(
        isAr ? "ar-SA-u-ca-gregory-nu-latn" : "en-US",
        { month: "short", day: "numeric", year: "numeric" }
      );

  return (
    <button
      type="button"
      onClick={onSelect}
      className={`rased-daily-card ${selected ? "is-selected" : ""} ${card.isToday ? "is-today" : ""} ${card.isPrediction ? "is-prediction" : ""}`}
      aria-label={congestionText(card.congestionLevel, lang)}
    >
      <div className="rased-daily-row">
        <div className="rased-daily-day">
          <span className="rased-daily-weekday">{primaryLabel}</span>
          <span className="rased-daily-date">{secondaryLabel}</span>
        </div>

        <div className="rased-daily-mid">
          {card.isToday && (
            <span className="rased-badge rased-badge-today">
              {isAr ? "اليوم" : "Today"}
            </span>
          )}
          {!card.isToday && card.isPrediction && (
            <span className="rased-badge rased-badge-pred">
              {isAr ? "تنبؤ" : "Forecast"}
            </span>
          )}
        </div>

        <div className="rased-daily-pred" title={isAr ? "التنبؤ" : "Forecast"}>
          <svg className="rased-daily-pred-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <polyline points="3 17 9 11 13 15 21 7" />
            <polyline points="14 7 21 7 21 14" />
          </svg>
          <span className="rased-daily-pred-val">{formatCompact(card.predictedTotal, lang)}</span>
        </div>

        <span
          className="rased-daily-cong-dot-only"
          style={{ background: c.bg, boxShadow: `0 0 8px ${c.ring}` }}
          title={congestionText(card.congestionLevel, lang)}
        />
      </div>

      {unavailable && (
        <div className="rased-daily-unavailable-hint">
          {isAr ? "التنبؤ فقط (بيانات تاريخية قيد الاستعادة)" : "Forecast only (history pending)"}
        </div>
      )}
    </button>
  );
}
