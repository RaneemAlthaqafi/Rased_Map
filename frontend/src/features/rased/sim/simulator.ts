/**
 * Rased traffic simulation. Rule-based + seeded randomness to produce
 * operationally-believable numbers without real backend data.
 *
 * Design notes:
 *  - Hourly granularity is the source of truth; daily/weekly/monthly are
 *    aggregated from hourlies.
 *  - Baselines come from each port's tier, passenger/truck bias, and corridor
 *    type so البطحاء, الحديثة, الخفجي, جسر الملك فهد feel busier than
 *    الربع الخالي by construction.
 *  - The only non-deterministic input is the current-hour "live" jitter, which
 *    is capped so the experience doesn't flicker between renders.
 *  - Historical data before the 2026 backfill is flagged unavailable (the data
 *    team is still restoring 2024+); the UI must surface that gracefully.
 */

import {
  PORT_SEEDS,
  type PortSeed,
  type CorridorType,
  type BaselinePriority,
} from "../data/ports";
import type {
  CongestionLevel,
  DailyTrafficCard,
  ForecastSeriesPoint,
  HourlyTrafficPoint,
  LaneAllocation,
  LaneType,
  PortOperationalState,
  PortTrafficSnapshot,
  ResourceAllocation,
  ShiftStatus,
  ShiftSummary,
  Timeframe,
} from "../types";
import { hashSeed, mulberry32, rand, randInt } from "./random";

// The earliest date our simulator claims "observed" data for. Earlier dates
// are marked historyUnavailable so the UI never invents numbers the data team
// hasn't restored yet.
const HISTORY_AVAILABLE_FROM = "2026-01-01";

const AR_WEEKDAY_SHORT = ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];
const EN_WEEKDAY_SHORT = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** Per-port realistic daily baseline. Falls back to tier defaults if the port
 *  doesn't carry a historical figure (kept for safety). Numbers come from real
 *  pre-disruption RASED records (2021+ with pre-COVID lag references). */
function portBase(port: PortSeed): number {
  if (port.historicalDailyBaseline && port.historicalDailyBaseline > 0) {
    return port.historicalDailyBaseline;
  }
  return tierBase(port.baselinePriority);
}

function tierBase(tier: BaselinePriority): number {
  switch (tier) {
    case "tier1": return 5200;
    case "tier2": return 2400;
    case "tier3": return 900;
  }
}

function corridorMultiplier(c: CorridorType): number {
  switch (c) {
    case "causeway": return 1.35;
    case "east_gulf": return 1.15;
    case "kuwait_border": return 1.1;
    case "jordan_iraq": return 1.0;
    case "yemen_border": return 0.75;
    case "oman_empty": return 0.55;
  }
}

/** Hour-of-day shape. Different corridor types get different profiles. */
function hourShape(hour: number, bias: { passenger: number; truck: number }): {
  vehicles: number;
  passengerShare: number;
  truckShare: number;
} {
  // Morning passenger peak, evening passenger peak, late-night truck wave.
  const morningPeak = Math.exp(-Math.pow((hour - 9) / 2.2, 2));     // ~07-11
  const eveningPeak = Math.exp(-Math.pow((hour - 19) / 2.4, 2));     // ~17-22
  const nightTruck = Math.exp(-Math.pow((hour - 2) / 2.8, 2));       // ~23-05
  const middayDip = Math.exp(-Math.pow((hour - 14) / 4.0, 2)) * 0.6;

  const passengerShape = morningPeak * 0.9 + eveningPeak * 1.0 + middayDip * 0.5 + 0.15;
  const truckShape = nightTruck * 1.05 + eveningPeak * 0.25 + 0.20;

  const vehicles = passengerShape * bias.passenger + truckShape * bias.truck;

  const passengerShare = (passengerShape * bias.passenger) / Math.max(vehicles, 1e-6);
  const truckShare = (truckShape * bias.truck) / Math.max(vehicles, 1e-6);

  return { vehicles, passengerShare, truckShare };
}

/** Day-of-week multiplier: Thu/Fri peak for travelers, Sun mid-week dip. */
function weekdayMultiplier(day: number, corridor: CorridorType): number {
  // JS getDay(): 0=Sun, 4=Thu, 5=Fri, 6=Sat
  const traveler = corridor === "causeway" || corridor === "jordan_iraq";
  if (traveler) {
    return [0.88, 0.80, 0.82, 0.90, 1.18, 1.28, 1.12][day]; // weekend spike
  }
  return [0.95, 0.92, 0.93, 0.96, 1.05, 1.00, 0.98][day];
}

/** Cheap seasonal shape: slight summer/Hajj travel lift for passenger ports. */
function seasonalMultiplier(date: Date, corridor: CorridorType): number {
  const m = date.getMonth() + 1;
  // Summer travel June-Aug
  const summer = m >= 6 && m <= 8 ? 1.15 : 1.0;
  // Winter causeway trips slightly up Jan/Feb
  const winter = m <= 2 && corridor === "causeway" ? 1.08 : 1.0;
  // Hajj placeholder (approx Dhul-Hijjah around June/July by Gregorian drift)
  return summer * winter;
}

function congestionFromLoad(load: number): { score: number; level: CongestionLevel } {
  const score = Math.min(100, Math.max(0, Math.round(load)));
  let level: CongestionLevel = "low";
  if (score >= 80) level = "severe";
  else if (score >= 60) level = "high";
  else if (score >= 35) level = "moderate";
  return { score, level };
}

function dateKey(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function parseDate(s: string): Date {
  return new Date(s + "T00:00:00Z");
}

function isWeekend(d: Date): boolean {
  const dow = d.getUTCDay();
  return dow === 5 || dow === 6; // Fri, Sat
}

export function generateHourlyDay(port: PortSeed, dateStr: string): HourlyTrafficPoint[] {
  const date = parseDate(dateStr);
  const seed = hashSeed("hour", port.portCd, dateStr);
  const rng = mulberry32(seed);
  const dayMul =
    portBase(port) *
    corridorMultiplier(port.corridorType) *
    weekdayMultiplier(date.getUTCDay(), port.corridorType) *
    seasonalMultiplier(date, port.corridorType);

  const bias = { passenger: port.passengerBias, truck: port.truckBias };

  // Day-level shocks (weather, incidents, logistics spikes) — rare but
  // noticeable so the 30-day chart has realistic variance, not a clean wave.
  const shockDay = rand(rng, 0, 1);
  const shockMul =
    shockDay > 0.92 ? 1.35 :
    shockDay < 0.07 ? 0.55 :
    shockDay > 0.8 ? 1.15 :
    shockDay < 0.2 ? 0.86 : 1.0;

  const hours: HourlyTrafficPoint[] = [];
  for (let h = 0; h < 24; h++) {
    const shape = hourShape(h, bias);
    const base = (dayMul * shape.vehicles) / 24 * 3.0 * shockMul;
    // Hour-level noise is wider than before to avoid a too-smooth curve.
    const noise = 1 + rand(rng, -0.22, 0.22);
    const total = Math.max(0, Math.round(base * noise));
    const trucks = Math.round(total * shape.truckShare);
    const cars = Math.max(0, total - trucks);
    const passengers = Math.round(cars * (1.6 + port.passengerBias * 1.4));
    const inbound = Math.round(total * (0.48 + rand(rng, -0.07, 0.07)));
    const outbound = Math.max(0, total - inbound);

    const capacity = portBase(port) / 24 * 2.2;
    const load = (total / Math.max(capacity, 1)) * 100;
    const cong = congestionFromLoad(load);

    // Prediction has a separate bias+noise from actual — realistic forecast error.
    const predNoise = 1 + rand(rng, -0.12, 0.18);
    const predicted = Math.round((base / shockMul) * predNoise);

    hours.push({
      portCd: port.portCd,
      date: dateStr,
      hour: h,
      inbound,
      outbound,
      cars,
      trucks,
      passengers,
      congestionScore: cong.score,
      predictedTotal: Math.max(0, predicted),
    });
  }
  return hours;
}

export function generateDailyCard(port: PortSeed, dateStr: string): DailyTrafficCard {
  const date = parseDate(dateStr);
  const hours = generateHourlyDay(port, dateStr);
  const historyAvailable = dateStr >= HISTORY_AVAILABLE_FROM;

  const inboundSummary = hours.reduce((s, h) => s + h.inbound, 0);
  const outboundSummary = hours.reduce((s, h) => s + h.outbound, 0);
  const passengerSummary = hours.reduce((s, h) => s + h.passengers, 0);
  const trucksSummary = hours.reduce((s, h) => s + h.trucks, 0);
  const carsSummary = hours.reduce((s, h) => s + h.cars, 0);
  const actualTotal = inboundSummary + outboundSummary;
  const predictedTotal = hours.reduce((s, h) => s + h.predictedTotal, 0);

  const peakCong = Math.max(...hours.map((h) => h.congestionScore));
  const cong = congestionFromLoad(peakCong);

  const today = new Date();
  const todayKey = dateKey(today);
  const isFutureOrToday = dateStr >= todayKey;

  return {
    portCd: port.portCd,
    date: dateStr,
    weekdayLabel: AR_WEEKDAY_SHORT[date.getUTCDay()],
    weekdayLabelEn: EN_WEEKDAY_SHORT[date.getUTCDay()],
    // For past + today + future we always expose populated values so the drill-
    // down never shows zeros. Future days are marked `isPrediction` at the card
    // level — the UI styles the card as a forecast, but the numbers are still
    // meaningful (predicted totals, not observations).
    inboundSummary: historyAvailable ? inboundSummary : 0,
    outboundSummary: historyAvailable ? outboundSummary : 0,
    passengerSummary: historyAvailable ? passengerSummary : 0,
    trucksSummary: historyAvailable ? trucksSummary : 0,
    carsSummary: historyAvailable ? carsSummary : 0,
    actualTotal: historyAvailable && !isFutureOrToday ? actualTotal : 0,
    predictedTotal,
    congestionLevel: historyAvailable ? cong.level : "low",
    congestionScore: historyAvailable ? cong.score : 0,
    isToday: dateStr === todayKey,
    isWeekend: isWeekend(date),
    historyUnavailable: !historyAvailable,
    isPrediction: isFutureOrToday,
    bucket: "day",
  };
}

/**
 * Forecast series spanning the past 10 days (observed) + today + 20 days ahead
 * (predicted). The chart draws two overlapping lines: actual (historic) and
 * predicted (today onward).
 */
export function generateForecast30d(
  port: PortSeed,
  anchorDateStr: string
): ForecastSeriesPoint[] {
  const anchor = parseDate(anchorDateStr);
  const todayKey = dateKey(new Date());
  const out: ForecastSeriesPoint[] = [];
  const pastDays = 10;
  const futureDays = 20;
  for (let i = -pastDays; i < futureDays; i++) {
    const d = new Date(anchor);
    d.setUTCDate(d.getUTCDate() + i);
    const k = dateKey(d);
    const hours = generateHourlyDay(port, k);
    const predicted = hours.reduce((s, h) => s + h.predictedTotal, 0);
    const actual = hours.reduce((s, h) => s + h.inbound + h.outbound, 0);
    const passengers = hours.reduce((s, h) => s + h.passengers, 0);
    const trucks = hours.reduce((s, h) => s + h.trucks, 0);
    const congAvg = hours.reduce((s, h) => s + h.congestionScore, 0) / hours.length;
    const isFutureOrToday = k >= todayKey;
    const historyAvailable = k >= HISTORY_AVAILABLE_FROM;
    out.push({
      portCd: port.portCd,
      date: k,
      predictedVehicles: predicted,
      predictedPassengers: passengers,
      predictedTrucks: trucks,
      congestionEstimate: Math.round(congAvg),
      isToday: k === todayKey,
      isPrediction: isFutureOrToday,
      actualVehicles: !isFutureOrToday && historyAvailable ? actual : undefined,
    });
  }
  return out;
}

/** Bucket raw daily cards into weekly or monthly rollups. */
export function bucketCards(
  days: DailyTrafficCard[],
  bucket: "week" | "month"
): DailyTrafficCard[] {
  const size = bucket === "week" ? 7 : 30;
  // Group into chunks of size; align by most-recent so the latest bucket is partial if needed.
  const todayKey = dateKey(new Date());
  const chunks: DailyTrafficCard[][] = [];
  // Iterate newest-to-oldest so the first bucket captures the most recent span.
  const reversed = [...days].reverse();
  for (let i = 0; i < reversed.length; i += size) {
    chunks.push(reversed.slice(i, i + size));
  }
  return chunks
    .map((chunk) => {
      const first = chunk[chunk.length - 1]; // oldest in this bucket
      const last = chunk[0];                  // newest in this bucket
      if (!first || !last) return null;
      const sum = (pick: (c: DailyTrafficCard) => number) => chunk.reduce((s, c) => s + pick(c), 0);
      const inbound = sum((c) => c.inboundSummary);
      const outbound = sum((c) => c.outboundSummary);
      const passengers = sum((c) => c.passengerSummary);
      const trucks = sum((c) => c.trucksSummary);
      const cars = sum((c) => c.carsSummary);
      const actualTotal = sum((c) => c.actualTotal);
      const predictedTotal = sum((c) => c.predictedTotal);
      const peakScore = Math.max(...chunk.map((c) => c.congestionScore));
      const cong = congestionFromLoad(peakScore);
      const hasToday = chunk.some((c) => c.isToday);
      const isPrediction = chunk.every((c) => c.isPrediction) || (bucket === "week" && last.isPrediction);
      const fmtFrom = new Date(first.date + "T00:00:00Z");
      const fmtTo = new Date(last.date + "T00:00:00Z");
      const optShort: Intl.DateTimeFormatOptions = { month: "short", day: "numeric" };
      const labelAr = `${fmtFrom.toLocaleDateString("ar-SA-u-ca-gregory", optShort)} – ${fmtTo.toLocaleDateString("ar-SA-u-ca-gregory", optShort)}`;
      const labelEn = `${fmtFrom.toLocaleDateString("en-US", optShort)} – ${fmtTo.toLocaleDateString("en-US", optShort)}`;
      const anchor: DailyTrafficCard = {
        portCd: last.portCd,
        date: last.date,
        weekdayLabel: bucket === "week" ? "أسبوع" : "شهر",
        weekdayLabelEn: bucket === "week" ? "Week" : "Month",
        inboundSummary: inbound,
        outboundSummary: outbound,
        passengerSummary: passengers,
        trucksSummary: trucks,
        carsSummary: cars,
        predictedTotal,
        actualTotal,
        congestionLevel: cong.level,
        congestionScore: cong.score,
        isToday: hasToday,
        isWeekend: false,
        historyUnavailable: chunk.every((c) => c.historyUnavailable),
        isPrediction,
        bucket,
        bucketLabelAr: labelAr,
        bucketLabelEn: labelEn,
      };
      return anchor;
    })
    .filter((c): c is DailyTrafficCard => c !== null);
  void todayKey; // reserved — today is flagged via hasToday above
}

/**
 * Generates a window of daily cards around today. Includes both past
 * (observed) and future (predicted) days so the panel list can show the
 * forecast user-side as well.
 *
 *  • pastCount = how many days before today to include
 *  • futureCount = how many days after today (excluding today) to include
 *  • Result ordered oldest → today → future (chronological).
 */
export function generateRecentDailyCards(
  port: PortSeed,
  pastCount: number,
  anchorDateStr: string,
  futureCount: number = 0
): DailyTrafficCard[] {
  const anchor = parseDate(anchorDateStr);
  const cards: DailyTrafficCard[] = [];
  for (let i = pastCount; i >= 1; i--) {
    const d = new Date(anchor);
    d.setUTCDate(d.getUTCDate() - i);
    cards.push(generateDailyCard(port, dateKey(d)));
  }
  // Today
  cards.push(generateDailyCard(port, anchorDateStr));
  // Future
  for (let i = 1; i <= futureCount; i++) {
    const d = new Date(anchor);
    d.setUTCDate(d.getUTCDate() + i);
    cards.push(generateDailyCard(port, dateKey(d)));
  }
  return cards;
}

/**
 * "Live" current snapshot. Uses the hourly value for the current hour and
 * applies a small bounded jitter for the animated-vehicle count so the map
 * feels alive without flickering between renders.
 */
export function generateSnapshot(port: PortSeed): PortTrafficSnapshot {
  const now = new Date();
  const dateStr = dateKey(now);
  const hours = generateHourlyDay(port, dateStr);
  const h = hours[now.getUTCHours()];
  const hourSeed = hashSeed("snap", port.portCd, dateStr, String(now.getUTCHours()));
  const rng = mulberry32(hourSeed);

  const total = h.inbound + h.outbound;
  const capacity = portBase(port) / 24 * 2.2;
  const load = (total / Math.max(capacity, 1)) * 100;
  const cong = congestionFromLoad(load);

  // Active vehicle visuals on the map: intentionally wider than before so
  // congestion differences read clearly on the national map.
  const visualCap =
    port.baselinePriority === "tier1" ? 14 : port.baselinePriority === "tier2" ? 10 : 6;
  const liveness = Math.min(1, total / Math.max(capacity * 1.2, 1));
  const congestionBoost =
    cong.level === "severe" ? 1 :
    cong.level === "high" ? 0.8 :
    cong.level === "moderate" ? 0.55 : 0.28;
  const activityBlend = Math.min(1, liveness * 0.78 + congestionBoost * 0.52);
  const activeVehicleVisuals = Math.max(
    port.baselinePriority === "tier3" ? 1 : 2,
    Math.round(activityBlend * visualCap + rand(rng, -0.8, 0.8))
  );
  const heatIntensity = Math.min(1, 0.28 + liveness * 0.46 + congestionBoost * 0.28);

  return {
    portCd: port.portCd,
    timestamp: now.toISOString(),
    inboundVehicles: h.inbound,
    outboundVehicles: h.outbound,
    cars: h.cars,
    trucks: h.trucks,
    passengers: h.passengers,
    congestionScore: cong.score,
    congestionLevel: cong.level,
    heatIntensity,
    activeVehicleVisuals,
    lastUpdatedAt: now.toISOString(),
  };
}

function shiftStatusFromLoad(load: number): ShiftStatus {
  if (load >= 80) return "red";
  if (load >= 55) return "amber";
  return "green";
}

function generateShiftSummaries(port: PortSeed, dateStr: string): ShiftSummary[] {
  const seed = hashSeed("shift", port.portCd, dateStr);
  const rng = mulberry32(seed);
  const hours = generateHourlyDay(port, dateStr);

  const windows: Array<{ id: string; nameAr: string; nameEn: string; start: string; end: string; range: [number, number] }> = [
    { id: "A", nameAr: "وردية الصباح", nameEn: "Morning Shift", start: "06:00", end: "14:00", range: [6, 14] },
    { id: "B", nameAr: "وردية العصر", nameEn: "Afternoon Shift", start: "14:00", end: "22:00", range: [14, 22] },
    { id: "C", nameAr: "وردية المساء", nameEn: "Evening Shift", start: "22:00", end: "06:00", range: [22, 30] },
  ];

  const tierStaff =
    port.baselinePriority === "tier1" ? 60 :
    port.baselinePriority === "tier2" ? 36 : 18;

  return windows.map((w) => {
    let windowTotal = 0;
    for (let h = w.range[0]; h < w.range[1]; h++) {
      const hh = h % 24;
      windowTotal += hours[hh].inbound + hours[hh].outbound;
    }
    const capacityWindow = (portBase(port) / 24) * (w.range[1] - w.range[0]) * 2.2;
    const load = Math.min(100, (windowTotal / Math.max(capacityWindow, 1)) * 100);
    const utilization = Math.min(100, Math.round(load * (0.85 + rand(rng, -0.05, 0.1))));
    const employees = Math.round(tierStaff * (0.9 + rand(rng, -0.1, 0.2)));
    const activeLanes = Math.max(
      2,
      Math.round((tierStaff / 6) * (0.8 + rand(rng, -0.1, 0.3)))
    );
    const checkpoint = Math.round(employees * 0.45);
    const xray = Math.round(employees * 0.18);

    return {
      shiftId: `${port.portCd}-${dateStr}-${w.id}`,
      shiftName: w.nameAr,
      shiftNameEn: w.nameEn,
      startTime: w.start,
      endTime: w.end,
      totalEmployees: employees,
      activeLanes,
      checkpointAllocation: checkpoint,
      xrayAllocation: xray,
      utilizationPercent: utilization,
      operationalLoad: Math.round(load),
      statusColor: shiftStatusFromLoad(load),
    };
  });
}

function generateLaneAllocations(port: PortSeed, dateStr: string): LaneAllocation[] {
  const seed = hashSeed("lane", port.portCd, dateStr);
  const rng = mulberry32(seed);

  const laneTypes: LaneType[] =
    port.corridorType === "causeway"
      ? ["passenger_car", "passenger_car", "bus", "express", "truck", "inspection"]
      : port.truckBias > port.passengerBias
        ? ["truck", "truck", "passenger_car", "passenger_car", "inspection"]
        : ["passenger_car", "passenger_car", "passenger_car", "truck", "bus", "inspection"];

  return laneTypes.map((type, idx) => {
    const forecastLoad = Math.min(100, Math.round(rand(rng, 40, 92)));
    const staff = randInt(rng, 3, 8);
    const util = Math.min(100, Math.round(forecastLoad * (0.85 + rand(rng, -0.1, 0.15))));
    return {
      laneId: `${port.portCd}-L${idx + 1}`,
      laneType: type,
      assignedShift: idx % 3 === 0 ? "A" : idx % 3 === 1 ? "B" : "C",
      forecastLoad,
      staffCount: staff,
      utilizationPercent: util,
      checkpointAssigned: type === "inspection" ? 0 : Math.max(1, Math.round(staff * 0.6)),
      xrayAssigned: type === "truck" || type === "inspection" ? Math.max(1, Math.round(staff * 0.35)) : 0,
    };
  });
}

export function generateResourceAllocation(
  port: PortSeed,
  dateStr: string
): ResourceAllocation {
  const shifts = generateShiftSummaries(port, dateStr);
  const lanes = generateLaneAllocations(port, dateStr);
  return {
    portCd: port.portCd,
    date: dateStr,
    shiftSummaries: shifts,
    laneAllocations: lanes,
    totalCheckpointStaff: shifts.reduce((s, x) => s + x.checkpointAllocation, 0),
    totalXrayStaff: shifts.reduce((s, x) => s + x.xrayAllocation, 0),
    totalInspectionResources:
      lanes.filter((l) => l.laneType === "inspection").reduce((s, l) => s + l.staffCount, 0) +
      shifts.reduce((s, x) => s + x.xrayAllocation, 0),
  };
}

export function buildOperationalState(
  portCd: string,
  timeframe: Timeframe,
  selectedDateStr: string
): PortOperationalState | null {
  const port = PORT_SEEDS.find((p) => p.portCd === portCd);
  if (!port) return null;
  const todayKey = dateKey(new Date());

  // Always generate ~90 daily cards; the OperationalPanel buckets them into
  // weekly or monthly rollups based on the selected timeframe.
  void timeframe;
  // 30 past + today + 30 future = 61 day window. The panel slices this into
  // Week (7 days) or Month (30 days) views. Future days are flagged as
  // prediction so the UI styles them as forecast cards.
  const recentDays = generateRecentDailyCards(port, 30, todayKey, 30);

  return {
    portCd,
    selectedTimeframe: timeframe,
    selectedDate: selectedDateStr,
    snapshot: generateSnapshot(port),
    forecast30d: generateForecast30d(port, todayKey),
    recentDays,
    resources: generateResourceAllocation(port, selectedDateStr),
  };
}

export function snapshotsAll(): PortTrafficSnapshot[] {
  return PORT_SEEDS.map(generateSnapshot);
}

export { HISTORY_AVAILABLE_FROM };
