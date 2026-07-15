"use client";

import { useMemo, useState } from "react";
import type { EventInfo } from "@/lib/api/rased-api";
import type { ForecastSeriesPoint } from "../types";
import { RasedLightningChart } from "./charts/RasedLightningChart";
import { CHART_PALETTE } from "./charts/chartTheme";
import { weekdayLabel, dayMonthLabel } from "./charts/chartFormat";
import {
  AR,
  chartText,
  flowUnit,
  periodTitle,
  xAxisTitle,
  yAxisTitle,
  type FlowType,
  type RasedChartSeries,
} from "./charts/chartTypes";
import { selectPeakEventAnnotations } from "../lib/peaks";
import { eventDisplayName } from "../lib/eventLabels";

interface Props {
  series: ForecastSeriesPoint[];
  lang: "ar" | "en";
  compact?: boolean;
  metric?: "vehicles" | "passengers" | "trucks";
  /** "week" → weekday labels; "month" → day/month labels. */
  period?: "week" | "month";
  accent?: string;
  eventsByDate?: Map<string, EventInfo[]>;
  mode?: "dark" | "light";
  /** Called with the YYYY-MM-DD date when the user clicks a point on the chart. */
  onPointClick?: (date: string) => void;
  /** Plot height in px (viewport-derived by the dashboard). */
  height?: number;
}

export function ForecastMiniChart({
  series,
  lang,
  compact,
  metric = "vehicles",
  period = "week",
  accent = "#F08C3A",
  mode = "dark",
  eventsByDate,
  onPointClick,
  height = 300,
}: Props) {
  if (!series.length) return null;

  const pickPredicted = (s: ForecastSeriesPoint): number =>
    metric === "passengers" ? s.predictedPassengers
      : metric === "trucks" ? s.predictedTrucks
      : s.predictedVehicles;

  const pickActual = (s: ForecastSeriesPoint): number | null => {
    if (s.actualVehicles == null) return null;
    // Historical dates can have predictedVehicles=0; scaling by pred/base would
    // collapse the actual line to 0. Return the raw actual in that case.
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
      period={period}
      metric={metric}
      lang={lang}
      mode={mode}
      eventsByDate={eventsByDate}
      onPointClick={onPointClick}
      height={height}
    />
  );
}

/* ── Unified week/month chart (actual + expected + last-year) ──────────────── */
function MergedChart({
  series, pickPredicted, pickActual, period, metric, lang, mode, eventsByDate, onPointClick, height = 300,
}: {
  series: ForecastSeriesPoint[];
  pickPredicted: (s: ForecastSeriesPoint) => number;
  pickActual: (s: ForecastSeriesPoint) => number | null;
  period: "week" | "month";
  metric: "vehicles" | "passengers" | "trucks";
  lang: "ar" | "en";
  mode: "dark" | "light";
  eventsByDate?: Map<string, EventInfo[]>;
  onPointClick?: (date: string) => void;
  height?: number;
}) {
  const [showLastYear, setShowLastYear] = useState(false);
  const flow: FlowType = metric === "trucks" ? "trucks" : "passengers";
  const unit = flowUnit(flow, lang);
  const isAr = lang === "ar";

  const labelFor = (s: ForecastSeriesPoint): string =>
    period === "month" ? dayMonthLabel(s.date, lang) : weekdayLabel(s.date, lang);
  const hoverLabelFor = (s: ForecastSeriesPoint): string =>
    lang === "ar"
      ? `${dayMonthLabel(s.date, lang)} · ${weekdayLabel(s.date, lang)}`
      : `${dayMonthLabel(s.date, lang)} · ${weekdayLabel(s.date, lang)}`;

  const { chartSeries, hasPrevYear, eventMarkers } = useMemo(() => {
    const actual = series.map((s, i) => {
      const v = pickActual(s);
      return { x: i, labelAr: labelFor(s), hoverLabelAr: hoverLabelFor(s), value: v != null ? Math.round(v) : null, unitAr: unit, rawDate: s.date };
    });
    const expected = series.map((s, i) => {
      const v = pickPredicted(s);
      return { x: i, labelAr: labelFor(s), hoverLabelAr: hoverLabelFor(s), value: v > 0 ? Math.round(v) : null, unitAr: unit, rawDate: s.date };
    });
    const lastYear = series.map((s, i) => ({
      x: i,
      labelAr: labelFor(s),
      hoverLabelAr: hoverLabelFor(s),
      value: s.prevYearActual != null && s.prevYearActual > 0 ? Math.round(s.prevYearActual) : null,
      unitAr: unit,
      rawDate: s.date,
    }));
    const out: RasedChartSeries[] = [
      { key: "actual", labelAr: chartText(AR.actual, lang), color: CHART_PALETTE.actual, points: actual },
      { key: "expected", labelAr: chartText(AR.expected, lang), color: CHART_PALETTE.expected, dash: true, points: expected },
      { key: "lastYear", labelAr: chartText(AR.lastYear, lang), color: CHART_PALETTE.lastYear, dash: true, points: lastYear },
    ];
    // Top-3 peak events to annotate on the curve (one per top peak window).
    const predValues = series.map((s) => {
      const v = pickPredicted(s);
      return v > 0 ? v : null;
    });
    const eventMarkers = selectPeakEventAnnotations(series, predValues, eventsByDate, 3).map((a) => ({
      x: a.index,
      labelAr: eventDisplayName(a.event, lang),
    }));

    return { chartSeries: out, hasPrevYear: lastYear.some((p) => p.value != null), eventMarkers };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [series, period, metric, lang, eventsByDate]);

  return (
    <RasedLightningChart
      period={period}
      flowType={flow}
      titleAr={periodTitle(period, lang)}
      xAxisTitleAr={xAxisTitle(period, lang)}
      yAxisTitleAr={yAxisTitle(flow, lang)}
      series={chartSeries}
      eventMarkers={eventMarkers}
      showLastYear={showLastYear && hasPrevYear}
      onToggleLastYear={() => setShowLastYear((v) => !v)}
      lastYearDisabledHintAr={hasPrevYear ? undefined : (isAr ? "لا تتوفر بيانات العام الماضي" : "No last-year data")}
      onSelectIndex={onPointClick ? (i) => { const p = series[i]; if (p) onPointClick(p.date); } : undefined}
      mode={mode}
      lang={lang}
      height={height}
    />
  );
}

/* ── Compact sparkline (unchanged tiny inline SVG) ─────────────────────────── */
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
