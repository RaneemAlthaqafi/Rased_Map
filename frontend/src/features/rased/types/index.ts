/**
 * Rased frontend domain model. Strongly-typed shapes consumed by the map,
 * left panel, and bottom strip. These are UI-facing types; real backend
 * wiring can later project onto these.
 */

import type { PortSeed } from "../data/ports";

export type Timeframe = "day" | "week" | "month" | "year";

/** Optional "date-to-date" override for the top bar filter. */
export interface DateRange {
  from: string; // YYYY-MM-DD
  to: string;   // YYYY-MM-DD
}

export type CongestionLevel = "low" | "moderate" | "high" | "severe";

/** "all" shows every port; a level filters the heatmap to only that level. */
export type CongestionFilter = "all" | CongestionLevel;

/** Panel segment: which subset of traffic the left panel focuses on. */
export type PanelSegment =
  | "general"
  | "car_out"     // cars leaving KSA (departure)
  | "car_in"      // cars entering KSA (return)
  | "truck_out"
  | "truck_in";

export interface Port extends PortSeed {}

export interface PortTrafficSnapshot {
  portCd: string;
  timestamp: string; // ISO
  inboundVehicles: number;
  outboundVehicles: number;
  passengers: number;
  cars: number;
  trucks: number;
  congestionScore: number; // 0..100
  congestionLevel: CongestionLevel;
  /** Relative 0..1 used for the heatmap intensity. */
  heatIntensity: number;
  /** How many moving-vehicle visuals to render on the map for this port. */
  activeVehicleVisuals: number;
  lastUpdatedAt: string; // ISO
  /** Today's actual values (when uploaded), null otherwise. */
  todayActualPassengers?: number | null;
  todayActualCargo?: number | null;
  /** Whether the snapshot's primary numbers come from real data (true) or simulation (false). */
  isReal?: boolean;
  /** Date the today_* values refer to (YYYY-MM-DD). */
  todayDate?: string;
}

export interface HourlyTrafficPoint {
  portCd: string;
  date: string; // YYYY-MM-DD
  hour: number; // 0..23
  inbound: number;
  outbound: number;
  passengers: number;
  cars: number;
  trucks: number;
  congestionScore: number;
  predictedTotal: number;
}

export interface DailyTrafficCard {
  portCd: string;
  date: string; // YYYY-MM-DD
  weekdayLabel: string; // Arabic short weekday
  weekdayLabelEn: string;
  inboundSummary: number;
  outboundSummary: number;
  passengerSummary: number;
  trucksSummary: number;
  carsSummary: number;
  predictedTotal: number;
  actualTotal: number;
  congestionLevel: CongestionLevel;
  congestionScore: number;
  /** Flags for UI hints: today/weekend/historic. */
  isToday: boolean;
  isWeekend: boolean;
  /** True when historical backfill is missing — UI should degrade gracefully. */
  historyUnavailable?: boolean;
  /** Today's card and any future date are predictions (no observation yet). */
  isPrediction: boolean;
  /** Rollup metadata when this card represents a week or a month aggregation. */
  bucket?: "day" | "week" | "month";
  bucketLabelAr?: string;
  bucketLabelEn?: string;
}

export interface ForecastSeriesPoint {
  portCd: string;
  date: string;
  predictedVehicles: number;
  predictedPassengers: number;
  predictedTrucks: number;
  congestionEstimate: number;
  isToday: boolean;
  /** Observed total if the date is in the past and backfill exists. */
  actualVehicles?: number;
  /** True for today or any date after today → the card is a prediction, not an observation. */
  isPrediction: boolean;
  /** Actual total for the same calendar day one year earlier — used to draw
   *  the YoY comparison line on the daily chart. */
  prevYearActual?: number;
}

export type LaneType = "passenger_car" | "truck" | "bus" | "express" | "inspection";

export interface LaneAllocation {
  laneId: string;
  laneType: LaneType;
  assignedShift: string;
  forecastLoad: number; // 0..100
  staffCount: number;
  utilizationPercent: number;
  checkpointAssigned: number;
  xrayAssigned: number;
}

export type ShiftStatus = "green" | "amber" | "red";

export interface ShiftSummary {
  shiftId: string;
  shiftName: string;
  shiftNameEn: string;
  startTime: string;
  endTime: string;
  totalEmployees: number;
  activeLanes: number;
  checkpointAllocation: number;
  xrayAllocation: number;
  utilizationPercent: number;
  operationalLoad: number; // 0..100
  statusColor: ShiftStatus;
}

export interface ResourceAllocation {
  portCd: string;
  date: string;
  shiftSummaries: ShiftSummary[];
  laneAllocations: LaneAllocation[];
  totalCheckpointStaff: number;
  totalXrayStaff: number;
  totalInspectionResources: number;
}

export interface PortOperationalState {
  portCd: string;
  selectedTimeframe: Timeframe;
  selectedDate: string;
  snapshot: PortTrafficSnapshot;
  forecast30d: ForecastSeriesPoint[];
  recentDays: DailyTrafficCard[];
  resources: ResourceAllocation;
}
