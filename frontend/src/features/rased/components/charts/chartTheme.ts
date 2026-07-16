/**
 * Chart palette + per-mode resolved colors (spec §10).
 *
 * The default chart series colors live here so the right panel and the
 * day-details left rail never drift. Series-specific colors (actual / expected
 * / last-year / peak) are fixed; per-movement accent is available for callouts.
 */

// Series colors drawn from the existing dashboard palette (lib/colors.ts +
// format.ts) so the charts match the current government theme rather than
// introducing a new one.
//   actual   → teal      (existing "actual" color)
//   expected → orange     (clear contrast from actual teal and last-year amber)
//   lastYear → amber      (GROUP_ACCENTS import — distinct, on-theme)
//   peak     → red        (severe-congestion red)
export const CHART_PALETTE = {
  actual: "#4FBBBD",
  expected: "#F97316",
  lastYear: "#FABB33",
  peak: "#E84A41",
  events: "#B78CFF",
} as const;

export type ChartMode = "dark" | "light";

export interface ResolvedChartColors {
  grid: string;
  axisText: string;
  mutedText: string;
  tooltipBg: string;
  tooltipText: string;
  background: string;
  surface: string;
  border: string;
}

const DARK: ResolvedChartColors = {
  grid: "rgba(216, 237, 240, 0.16)",
  axisText: "#D8EDF0",
  mutedText: "#9CB9C2",
  tooltipBg: "rgba(4, 37, 42, 0.96)",
  tooltipText: "#EAF6F8",
  background: "transparent",
  surface: "rgba(6, 32, 38, 0.55)",
  border: "rgba(216, 237, 240, 0.14)",
};

const LIGHT: ResolvedChartColors = {
  grid: "rgba(11, 82, 96, 0.18)",
  axisText: "#0B5260",
  mutedText: "#2B6472",
  tooltipBg: "rgba(255, 255, 255, 0.97)",
  tooltipText: "#0B2329",
  background: "transparent",
  surface: "rgba(255, 255, 255, 0.96)",
  border: "rgba(11, 82, 96, 0.22)",
};

export function resolveColors(mode: ChartMode): ResolvedChartColors {
  return mode === "light" ? LIGHT : DARK;
}

/** Minimum readable type sizes (spec §13). */
export const CHART_FONTS = {
  title: 16,
  axisTitle: 14,
  axisTick: 13,
  tooltip: 13,
} as const;

export const CHART_LINE = {
  width: 2.6,
  pointSize: 7,
  lastYearWidth: 2.4,
} as const;
