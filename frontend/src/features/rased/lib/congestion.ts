import type { CongestionFilter, CongestionLevel, PortTrafficSnapshot } from "../types";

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

  // 75% weighs how far today is above the port's own normal day, while 25%
  // anchors the score to the port's observed/predicted peak. This keeps busy
  // ports from looking "severe" just because they are bigger than other ports.
  const normalScore = 50 + (normalRatio - 1) * 70;
  const peakScore = peakRatio * 100;

  return clampScore(normalScore * 0.75 + peakScore * 0.25);
}

export function congestionScoreFromCapacityUtilization(utilizationPct: number | null | undefined): number | null {
  if (utilizationPct == null || !Number.isFinite(utilizationPct)) return null;
  const utilization = Math.max(0, Number(utilizationPct));

  if (utilization <= 55) return clampScore(utilization * 0.55);
  if (utilization <= 75) return clampScore(35 + (utilization - 55) * 1.2);
  if (utilization <= 90) return clampScore(60 + (utilization - 75) * 1.6);
  return clampScore(85 + (utilization - 90) * 1.5);
}

export interface CongestionDemandPoint {
  demand: number;
  normalDailyDemand: number;
  peakDailyDemand?: number | null;
}

export function congestionScoresFromDemandSeries(points: CongestionDemandPoint[]): number[] {
  if (points.length === 0) return [];
  return points.map((p) =>
    congestionScoreFromDemand(p.demand, p.normalDailyDemand, p.peakDailyDemand)
  );
}

export function congestionLevelFromScore(score: number): CongestionLevel {
  const safeScore = clampScore(score);
  if (safeScore >= CONGESTION_SCORE_BANDS.severe.min) return "severe";
  if (safeScore >= CONGESTION_SCORE_BANDS.high.min) return "high";
  if (safeScore >= CONGESTION_SCORE_BANDS.moderate.min) return "moderate";
  return "low";
}

export function congestionFilterMatches(
  filter: CongestionFilter,
  snap: PortTrafficSnapshot | undefined,
): boolean {
  if (filter === "all") return true;
  if (!snap) return false;
  return congestionLevelFromScore(snap.congestionScore) === filter;
}

export function isCongestedSnapshot(snap: PortTrafficSnapshot): boolean {
  const level = congestionLevelFromScore(snap.congestionScore);
  return level === "high" || level === "severe";
}
