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

export interface CongestionDemandPoint {
  demand: number;
  normalDailyDemand: number;
  peakDailyDemand?: number | null;
}

export function congestionScoresFromDemandSeries(points: CongestionDemandPoint[]): number[] {
  if (points.length === 0) return [];

  const ownLoadScores = points.map((p) =>
    congestionScoreFromDemand(p.demand, p.normalDailyDemand, p.peakDailyDemand)
  );
  const demands = points.map((p) => Math.max(0, Number.isFinite(p.demand) ? p.demand : 0));
  const minDemand = Math.min(...demands);
  const maxDemand = Math.max(...demands);
  const spread = maxDemand - minDemand;

  if (spread <= 0) return ownLoadScores;

  return points.map((point, index) => {
    const relativeDemandScore = ((demands[index] - minDemand) / spread) * 100;
    const ownLoadScore = ownLoadScores[index];

    // The map-level filter should reflect what is busiest among the ports
    // currently loaded on the page, while still respecting each port's normal
    // and peak history. This prevents big ports from being hidden as "low" just
    // because their own long-run average is also big.
    return clampScore(relativeDemandScore * 0.8 + ownLoadScore * 0.2);
  });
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
