/**
 * API → UI view-models. This is where wire shapes (mixed casing, nullable
 * fields) become clean, honest domain objects. The honesty rules from the web
 * are preserved: a value is only "real" when the backend actually provides it;
 * future/today dates are predictions; missing data is surfaced, never faked.
 */
import type { ForecastPoint, HourlyForecastPoint, PortSummary } from "@/api/types";
import {
  congestionColor,
  congestionLevelFromScore,
  congestionScoreFromCapacityUtilization,
  congestionScoreFromDemand,
  type CongestionLevel,
} from "./congestion";
import { getPortSeed, PORT_SEEDS } from "./ports";

export interface PortCardVM {
  portCd: string;
  nameAr: string;
  nameEn: string;
  latitude: number;
  longitude: number;
  /** True when the backend returned a real summary for this port. */
  hasData: boolean;
  totalToday: number | null;
  predictedPassenger: number | null;
  predictedCargo: number | null;
  actualPassenger: number | null;
  actualCargo: number | null;
  /** Today's headline number comes from actuals when present, else prediction. */
  isReal: boolean;
  todayDate: string | null;
  capacityUtilizationPct: number | null;
  avgDaily: number | null;
  congestionScore: number | null;
  congestionLevel: CongestionLevel | null;
  dateMin: string | null;
  dateMax: string | null;
}

function num(v: number | null | undefined): number | null {
  return v == null || !Number.isFinite(v) ? null : v;
}

export function transformPortSummary(s: PortSummary): PortCardVM {
  const seed = getPortSeed(s.port_cd);
  const predPax = num(s.today_predicted_passenger);
  const predCargo = num(s.today_predicted_cargo);
  const actPax = num(s.today_actual_passenger);
  const actCargo = num(s.today_actual_cargo);

  const pax = actPax ?? predPax;
  const cargo = actCargo ?? predCargo;
  const totalToday = pax == null && cargo == null ? null : (pax ?? 0) + (cargo ?? 0);
  const isReal = actPax != null || actCargo != null;

  // Prefer capacity utilization for congestion; fall back to demand-vs-normal.
  let score: number | null = congestionScoreFromCapacityUtilization(s.capacity_utilization_pct);
  if (score == null && totalToday != null && num(s.normal_daily_volume) != null) {
    score = congestionScoreFromDemand(
      totalToday,
      s.normal_daily_volume as number,
      s.capacity_daily_volume,
    );
  }

  return {
    portCd: String(s.port_cd),
    nameAr: seed?.nameAr ?? s.port_name,
    nameEn: seed?.nameEn ?? s.port_name,
    latitude: seed?.latitude ?? s.latitude,
    longitude: seed?.longitude ?? s.longitude,
    hasData: true,
    totalToday,
    predictedPassenger: predPax,
    predictedCargo: predCargo,
    actualPassenger: actPax,
    actualCargo: actCargo,
    isReal,
    todayDate: s.today_date ?? null,
    capacityUtilizationPct: num(s.capacity_utilization_pct),
    avgDaily: num(s.avg_daily_volume),
    congestionScore: score,
    congestionLevel: score == null ? null : congestionLevelFromScore(score),
    dateMin: s.date_min ?? null,
    dateMax: s.date_max ?? null,
  };
}

/** A placeholder card for a port the backend returned no summary for. */
export function emptyPortCard(portCd: string): PortCardVM {
  const seed = getPortSeed(portCd);
  return {
    portCd,
    nameAr: seed?.nameAr ?? portCd,
    nameEn: seed?.nameEn ?? portCd,
    latitude: seed?.latitude ?? 0,
    longitude: seed?.longitude ?? 0,
    hasData: false,
    totalToday: null,
    predictedPassenger: null,
    predictedCargo: null,
    actualPassenger: null,
    actualCargo: null,
    isReal: false,
    todayDate: null,
    capacityUtilizationPct: null,
    avgDaily: null,
    congestionScore: null,
    congestionLevel: null,
    dateMin: null,
    dateMax: null,
  };
}

/**
 * Build a card for every one of the 11 ports, merging in live summaries.
 * Ports without a backend summary are returned with hasData=false so the UI
 * can show a clear "no data" state instead of a fake value.
 */
export function buildPortCards(summaries: PortSummary[] | undefined): PortCardVM[] {
  const byCd = new Map<string, PortSummary>();
  for (const s of summaries ?? []) byCd.set(String(s.port_cd), s);
  return PORT_SEEDS.map((seed) => {
    const s = byCd.get(seed.portCd);
    return s ? transformPortSummary(s) : emptyPortCard(seed.portCd);
  });
}

export function congestionColorForCard(card: PortCardVM) {
  return card.congestionLevel ? congestionColor(card.congestionLevel) : null;
}

// ── Forecast series ──────────────────────────────────────────────────────────

export interface ForecastSeriesPoint {
  date: string;
  predicted: number | null;
  lower: number | null;
  upper: number | null;
  actual: number | null;
  isPrediction: boolean; // today or future → prediction, not observation
}

export function buildForecastSeries(
  points: ForecastPoint[],
  todayDate: string,
): ForecastSeriesPoint[] {
  return [...points]
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((p) => ({
      date: p.date,
      predicted: num(p.predicted),
      lower: num(p.predicted_lower),
      upper: num(p.predicted_upper),
      actual: num(p.actual),
      isPrediction: p.date >= todayDate,
    }));
}

// ── Hourly / day detail ──────────────────────────────────────────────────────

export interface HourlyPointVM {
  hour: number;
  predicted: number | null;
}

export interface DayDetailVM {
  date: string;
  group: number;
  hours: HourlyPointVM[];
  peakHour: number | null;
  peakValue: number | null;
  total: number | null;
}

export function buildDayDetail(
  points: HourlyForecastPoint[],
  date: string,
  group: number,
): DayDetailVM {
  const hours: HourlyPointVM[] = Array.from({ length: 24 }, (_, hour) => ({
    hour,
    predicted: null as number | null,
  }));
  for (const p of points) {
    if (p.hour >= 0 && p.hour < 24) hours[p.hour] = { hour: p.hour, predicted: num(p.predicted) };
  }
  let peakHour: number | null = null;
  let peakValue: number | null = null;
  let total: number | null = null;
  for (const h of hours) {
    if (h.predicted == null) continue;
    total = (total ?? 0) + h.predicted;
    if (peakValue == null || h.predicted > peakValue) {
      peakValue = h.predicted;
      peakHour = h.hour;
    }
  }
  return { date, group, hours, peakHour, peakValue, total };
}
