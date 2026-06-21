/**
 * Chart palette + per-mode resolved colors (spec §10).
 *
 * The default chart series colors live here so the right panel and the
 * day-details left rail never drift. Series-specific colors (actual / expected
 * / last-year / peak) are fixed; per-movement accent is available for callouts.
 */

export const CHART_PALETTE = {
  actual: "#60D9DD",
  expected: "#8FB7FF",
  lastYear: "#D6F75A",
  peak: "#F43F5E",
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
  grid: "rgba(20, 60, 70, 0.12)",
  axisText: "#143C46",
  mutedText: "#4B6B73",
  tooltipBg: "rgba(255, 255, 255, 0.97)",
  tooltipText: "#0B2329",
  background: "transparent",
  surface: "rgba(240, 250, 251, 0.85)",
  border: "rgba(20, 60, 70, 0.16)",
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
