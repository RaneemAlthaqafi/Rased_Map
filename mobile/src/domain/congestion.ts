/** Congestion scoring/levels — ported verbatim from the web (lib/congestion.ts). */
export type CongestionLevel = "low" | "moderate" | "high" | "severe";
export type CongestionFilter = "all" | CongestionLevel;

export const CONGESTION_SCORE_BANDS: Record<CongestionLevel, { min: number; max: number }> = {
  low: { min: 0, max: 34 },
  moderate: { min: 35, max: 59 },
  high: { min: 60, max: 84 },
  severe: { min: 85, max: 100 },
};

function clampScore(value: number): number {
  return Math.max(0, Math.min(100, Math.round(Number.isFinite(value) ? value : 0)));
}

export function congestionScoreFromDemand(
  demand: number,
  normalDailyDemand: number,
  peakDailyDemand?: number | null,
): number {
  const safeDemand = Math.max(0, demand);
  const normal = Math.max(1, normalDailyDemand);
  const peak = Math.max(normal * 1.25, peakDailyDemand ?? normal * 1.8);
  const normalRatio = safeDemand / normal;
  const peakRatio = safeDemand / peak;
  const normalScore = 50 + (normalRatio - 1) * 70;
  const peakScore = peakRatio * 100;
  return clampScore(normalScore * 0.75 + peakScore * 0.25);
}

export function congestionScoreFromCapacityUtilization(
  utilizationPct: number | null | undefined,
): number | null {
  if (utilizationPct == null || !Number.isFinite(utilizationPct)) return null;
  const utilization = Math.max(0, Number(utilizationPct));
  if (utilization <= 55) return clampScore(utilization * 0.55);
  if (utilization <= 75) return clampScore(35 + (utilization - 55) * 1.2);
  if (utilization <= 90) return clampScore(60 + (utilization - 75) * 1.6);
  return clampScore(85 + (utilization - 90) * 1.5);
}

export function congestionLevelFromScore(score: number): CongestionLevel {
  const safeScore = clampScore(score);
  if (safeScore >= CONGESTION_SCORE_BANDS.severe.min) return "severe";
  if (safeScore >= CONGESTION_SCORE_BANDS.high.min) return "high";
  if (safeScore >= CONGESTION_SCORE_BANDS.moderate.min) return "moderate";
  return "low";
}

export interface CongestionColors {
  bg: string;
  fg: string;
  ring: string;
}

export function congestionColor(level: CongestionLevel): CongestionColors {
  switch (level) {
    case "severe":
      return { bg: "#E84A41", fg: "#fff", ring: "rgba(232,74,65,0.55)" };
    case "high":
      return { bg: "#FABB33", fg: "#1D3761", ring: "rgba(250,187,51,0.55)" };
    case "moderate":
      return { bg: "#0996D4", fg: "#fff", ring: "rgba(9,150,212,0.45)" };
    case "low":
    default:
      return { bg: "#4FBBBD", fg: "#0b1f3a", ring: "rgba(79,187,189,0.45)" };
  }
}
