"use client";

import { useState } from "react";
import { RasedLightningChart } from "./RasedLightningChart";
import type { ChartMode } from "./chartTheme";
import { CHART_PALETTE } from "./chartTheme";
import type { FlowType, MovementType, RasedChartSeries } from "./chartTypes";
import {
  AR,
  periodTitleAr,
  xAxisTitleAr,
  yAxisTitleAr,
  flowUnitAr,
  movementLabelAr,
} from "./chartTypes";

/**
 * Deterministic chart harness (spec §4). Renders the unified chart in every
 * period × flow × movement combination, with toggles for العام الماضي and
 * dark/light, so chart changes can be verified without the full operational
 * flow. Mock data is seeded (no Date.now / Math.random) so screenshots are
 * stable across runs.
 */

const WEEKDAYS_AR = ["السبت", "الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة"];

// Smooth deterministic curve in [0,1] — two daily peaks (morning + evening).
function dayShape(h: number): number {
  const morning = Math.exp(-((h - 8) ** 2) / 6);
  const evening = Math.exp(-((h - 18) ** 2) / 8);
  return 0.18 + 0.82 * Math.max(morning, evening * 0.9);
}

function buildDay(flow: FlowType): RasedChartSeries[] {
  const unit = flowUnitAr(flow);
  const base = flow === "trucks" ? 320 : 1900;
  const points = Array.from({ length: 24 }, (_, h) => ({
    x: h,
    labelAr: `${String(h).padStart(2, "0")}:00`,
    value: Math.round(base * dayShape(h)),
    unitAr: unit,
    rawHour: h,
  }));
  return [
    { key: "actual", labelAr: "الحركة المتوقعة", color: CHART_PALETTE.actual, points },
  ];
}

function weekSeries(flow: FlowType): RasedChartSeries[] {
  const unit = flowUnitAr(flow);
  const base = flow === "trucks" ? 260 : 4200;
  const actual = WEEKDAYS_AR.map((d, i) => ({
    x: i,
    labelAr: d,
    value: i <= 3 ? Math.round(base * (0.7 + 0.3 * Math.sin(i))) : null, // actual only for elapsed days
    unitAr: unit,
  }));
  const expected = WEEKDAYS_AR.map((d, i) => ({
    x: i,
    labelAr: d,
    value: Math.round(base * (0.75 + 0.35 * Math.sin(i + 0.4))),
    unitAr: unit,
  }));
  const lastYear = WEEKDAYS_AR.map((d, i) => ({
    x: i,
    labelAr: d,
    value: Math.round(base * (0.65 + 0.3 * Math.sin(i + 0.9))),
    unitAr: unit,
  }));
  return [
    { key: "actual", labelAr: AR.actual, color: CHART_PALETTE.actual, points: actual },
    { key: "expected", labelAr: AR.expected, color: CHART_PALETTE.expected, dash: true, points: expected },
    { key: "lastYear", labelAr: AR.lastYear, color: CHART_PALETTE.lastYear, dash: true, points: lastYear },
  ];
}

function monthSeries(flow: FlowType): RasedChartSeries[] {
  const unit = flowUnitAr(flow);
  const base = flow === "trucks" ? 1800 : 28000;
  const labels = ["1–7 يونيو", "8–14 يونيو", "15–21 يونيو", "22–30 يونيو"];
  const mk = (k: number) =>
    labels.map((l, i) => ({
      x: i,
      labelAr: l,
      value: Math.round(base * (0.8 + 0.25 * Math.sin(i + k))),
      unitAr: unit,
    }));
  return [
    { key: "actual", labelAr: AR.actual, color: CHART_PALETTE.actual, points: mk(0).map((p, i) => ({ ...p, value: i <= 2 ? p.value : null })) },
    { key: "expected", labelAr: AR.expected, color: CHART_PALETTE.expected, dash: true, points: mk(0.5) },
    { key: "lastYear", labelAr: AR.lastYear, color: CHART_PALETTE.lastYear, dash: true, points: mk(1.1) },
  ];
}

interface Scenario {
  id: string;
  period: "day" | "week" | "month";
  flow: FlowType;
  movement?: MovementType;
  series: (flow: FlowType) => RasedChartSeries[];
}

const SCENARIOS: Scenario[] = [
  { id: "day-pax-arrival", period: "day", flow: "passengers", movement: "arrival", series: buildDay },
  { id: "day-truck-import", period: "day", flow: "trucks", movement: "import", series: buildDay },
  { id: "week-pax-departure", period: "week", flow: "passengers", movement: "departure", series: weekSeries },
  { id: "week-truck-export", period: "week", flow: "trucks", movement: "export", series: weekSeries },
  { id: "month-pax", period: "month", flow: "passengers", series: monthSeries },
  { id: "month-truck", period: "month", flow: "trucks", series: monthSeries },
];

export function ChartHarness() {
  const [mode, setMode] = useState<ChartMode>("dark");
  const [showLastYear, setShowLastYear] = useState(false);

  return (
    <div className={`rased-chart-harness rased-chart-harness-${mode}`} dir="rtl">
      <header className="rased-chart-harness-bar">
        <h1>مختبر الرسوم — Rased Charts QA</h1>
        <div className="rased-chart-harness-controls">
          <button
            type="button"
            className={mode === "dark" ? "is-on" : ""}
            onClick={() => setMode((m) => (m === "dark" ? "light" : "dark"))}
          >
            {mode === "dark" ? "الوضع الداكن" : "الوضع الفاتح"}
          </button>
          <button
            type="button"
            className={showLastYear ? "is-on" : ""}
            onClick={() => setShowLastYear((v) => !v)}
          >
            {AR.lastYear}: {showLastYear ? "ظاهر" : "مخفي"}
          </button>
        </div>
      </header>

      <div className="rased-chart-harness-grid">
        {SCENARIOS.map((sc) => {
          const period = sc.period;
          const movementAr = movementLabelAr(sc.movement);
          const periodAr = period === "day" ? AR.day : period === "week" ? AR.week : AR.month;
          const flowAr = sc.flow === "trucks" ? "شاحنات" : "مسافرين";
          const hasLastYear = sc.series(sc.flow).some((s) => s.key === "lastYear");
          return (
            <section key={sc.id} className="rased-chart-harness-cell">
              <div className="rased-chart-harness-cell-meta">
                {periodAr} · {flowAr}
                {movementAr ? ` · ${movementAr}` : ""}
              </div>
              <RasedLightningChart
                period={period}
                flowType={sc.flow}
                movementType={sc.movement}
                titleAr={periodTitleAr(period)}
                takeawayAr={movementAr ? `${movementAr} — ${flowUnitAr(sc.flow)}` : undefined}
                xAxisTitleAr={xAxisTitleAr(period)}
                yAxisTitleAr={yAxisTitleAr(sc.flow)}
                series={sc.series(sc.flow)}
                showLastYear={hasLastYear ? showLastYear : false}
                onToggleLastYear={hasLastYear ? () => setShowLastYear((v) => !v) : undefined}
                mode={mode}
                height={300}
              />
            </section>
          );
        })}
      </div>
    </div>
  );
}
