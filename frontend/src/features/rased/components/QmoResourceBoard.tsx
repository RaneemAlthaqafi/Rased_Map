"use client";

import { useEffect, useMemo, useState } from "react";
import type { PortSeed } from "../data/ports";
import type { PanelSegment, PortOperationalState, ShiftStatus } from "../types";
import { formatNum } from "../lib/format";
import {
  fetchQmoResourceBoard,
  type ForecastPoint,
  type QmoRecommendation,
  type QmoResourceBoardResponse as QmoApiResourceBoardResponse,
} from "@/lib/api/rased-api";

interface Props {
  port: PortSeed;
  state: PortOperationalState;
  forecastRows: ForecastPoint[];
  selectedDate: string;
  lang: "ar" | "en";
  onStageSelect?: (segment: PanelSegment) => void;
}

type BoardMode = "loading" | "qmo" | "fallback";
type QmoRiskLevel = "green" | "amber" | "red";
type QmoActionKey =
  | "open_additional_lanes"
  | "reassign_staff"
  | "add_staff"
  | "physical_capacity_limit"
  | "already_at_capacity";

interface QmoStagePressure {
  id: string;
  name: string;
  name_ar?: string | null;
  utilization: number;
  current_lanes?: number | null;
  needed_lanes?: number | null;
  current_staff?: number | null;
  needed_staff?: number | null;
  is_bottleneck?: boolean;
}

interface QmoShiftReadiness {
  shift_id: string;
  name: string;
  name_ar?: string | null;
  readiness_score: number;
  utilization: number;
  current_staff: number;
  needed_staff: number;
  current_lanes: number;
  needed_lanes: number;
  risk_level?: QmoRiskLevel | null;
  start_time?: string | null;
  end_time?: string | null;
}

interface QmoActionCard {
  key: QmoActionKey;
  priority: number;
  state: "recommended" | "watch" | "blocked" | "done";
  value?: number | null;
  label?: string | null;
  label_ar?: string | null;
}

interface QmoBoardModel {
  port_cd: number;
  date: string;
  readiness_score: number;
  risk_level: QmoRiskLevel;
  mission_status: string;
  mission_status_ar?: string | null;
  peak_hour: string;
  bottleneck_stage: string;
  lane_current: number;
  lane_needed: number;
  staff_current: number;
  staff_needed: number;
  capacity_limit?: boolean | null;
  stages: QmoStagePressure[];
  shifts: QmoShiftReadiness[];
  actions: QmoActionCard[];
  source?: "qmo" | "fallback" | string | null;
  updated_at?: string | null;
}

interface StageView extends QmoStagePressure {
  segment: PanelSegment;
  labelEn: string;
  labelAr: string;
}

const STAGE_DEFS: Array<{
  id: string;
  segment: PanelSegment;
  group: number;
  labelEn: string;
  labelAr: string;
}> = [
  { id: "arrival", segment: "car_in", group: 1, labelEn: "Arrival", labelAr: "قدوم" },
  { id: "departure", segment: "car_out", group: 2, labelEn: "Departure", labelAr: "مغادرة" },
  { id: "import", segment: "truck_in", group: 3, labelEn: "Import", labelAr: "استيراد" },
  { id: "export", segment: "truck_out", group: 4, labelEn: "Export", labelAr: "تصدير" },
];

const ACTION_ORDER: QmoActionKey[] = [
  "open_additional_lanes",
  "reassign_staff",
  "add_staff",
  "physical_capacity_limit",
  "already_at_capacity",
];

const clamp = (value: number, min = 0, max = 100) =>
  Math.min(max, Math.max(min, Number.isFinite(value) ? value : min));

const avg = (values: number[]) =>
  values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0;

const round = (value: number) => Math.round(Number.isFinite(value) ? value : 0);

function riskFromScore(score: number): QmoRiskLevel {
  if (score >= 78) return "green";
  if (score >= 58) return "amber";
  return "red";
}

function riskFromUtilization(utilization: number): QmoRiskLevel {
  if (utilization >= 90) return "red";
  if (utilization >= 74) return "amber";
  return "green";
}

function riskFromShiftStatus(status: ShiftStatus | string | null | undefined): QmoRiskLevel {
  return status === "red" ? "red" : status === "amber" ? "amber" : "green";
}

function riskColor(risk: QmoRiskLevel): string {
  if (risk === "red") return "#E84A41";
  if (risk === "amber") return "#FABB33";
  return "#4FBBBD";
}

function stageSegmentFromId(id: string | undefined, fallback: PanelSegment): PanelSegment {
  const key = (id ?? "").toLowerCase();
  if (key.includes("arrival") || key.includes("inbound") || key.includes("car_in")) return "car_in";
  if (key.includes("departure") || key.includes("outbound") || key.includes("car_out")) return "car_out";
  if (key.includes("import") || key.includes("truck_in")) return "truck_in";
  if (key.includes("export") || key.includes("truck_out")) return "truck_out";
  return fallback;
}

function groupDemand(forecastRows: ForecastPoint[], group: number, selectedDate: string): number {
  const groupRows = forecastRows.filter((row) => row.group === group && row.predicted != null);
  const selected = groupRows
    .filter((row) => row.date === selectedDate)
    .reduce((sum, row) => sum + (row.predicted ?? 0), 0);
  if (selected > 0) return selected;

  const today = new Date().toISOString().slice(0, 10);
  const future = groupRows
    .filter((row) => row.date >= today)
    .slice(0, 7)
    .map((row) => row.predicted ?? 0);
  if (future.length) return avg(future);

  return avg(groupRows.map((row) => row.predicted ?? 0));
}

function fallbackGroupDemand(
  port: PortSeed,
  state: PortOperationalState,
  group: number,
): number {
  const snap = state.snapshot;
  if (group === 1) return snap.inboundVehicles * port.passengerBias;
  if (group === 2) return snap.outboundVehicles * port.passengerBias;
  if (group === 3) return snap.inboundVehicles * port.truckBias;
  return snap.outboundVehicles * port.truckBias;
}

function buildFallbackBoard({
  port,
  state,
  forecastRows,
  selectedDate,
}: {
  port: PortSeed;
  state: PortOperationalState;
  forecastRows: ForecastPoint[];
  selectedDate: string;
}): QmoBoardModel {
  const shifts = state.resources.shiftSummaries;
  const loadAvg = clamp(avg(shifts.map((shift) => Math.max(shift.operationalLoad, shift.utilizationPercent))), 38, 99);
  const laneCurrent = Math.max(
    state.resources.laneAllocations.length,
    ...shifts.map((shift) => shift.activeLanes),
    1,
  );
  const staffCurrent = Math.max(shifts.reduce((sum, shift) => sum + shift.totalEmployees, 0), 1);
  const laneNeeded = Math.max(laneCurrent, Math.ceil(laneCurrent * Math.max(1, loadAvg / 76)));
  const staffNeeded = Math.max(staffCurrent, Math.ceil(staffCurrent * Math.max(1, loadAvg / 78)));
  const laneGap = Math.max(0, laneNeeded - laneCurrent);
  const staffGap = Math.max(0, staffNeeded - staffCurrent);

  const demandValues = STAGE_DEFS.map((stage) => {
    const demand = groupDemand(forecastRows, stage.group, selectedDate);
    return demand > 0 ? demand : fallbackGroupDemand(port, state, stage.group);
  });
  const maxDemand = Math.max(...demandValues, 1);
  const stageLanes = Math.max(1, Math.round(laneCurrent / STAGE_DEFS.length));
  const staffPerStage = Math.max(1, Math.round(staffCurrent / STAGE_DEFS.length));

  const stages = STAGE_DEFS.map((stage, index): QmoStagePressure => {
    const demandPressure = (demandValues[index] / maxDemand) * 52;
    const sharedPressure = loadAvg * 0.42;
    const utilization = clamp(round(18 + demandPressure + sharedPressure), 22, 99);
    const neededMultiplier = Math.max(1, utilization / 78);
    return {
      id: stage.id,
      name: stage.labelEn,
      name_ar: stage.labelAr,
      utilization,
      current_lanes: stageLanes,
      needed_lanes: Math.max(stageLanes, Math.ceil(stageLanes * neededMultiplier)),
      current_staff: staffPerStage,
      needed_staff: Math.max(staffPerStage, Math.ceil(staffPerStage * neededMultiplier)),
    };
  });

  const bottleneck = stages.reduce((top, stage) =>
    stage.utilization > top.utilization ? stage : top,
  stages[0]);
  const readiness = clamp(round(100 - Math.max(0, loadAvg - 68) * 1.15 - laneGap * 4 - staffGap * 0.8), 34, 98);
  const riskLevel = riskFromScore(readiness);
  const peakByStage: Record<string, string> = {
    arrival: "09:00",
    departure: "17:00",
    import: "14:00",
    export: "20:00",
  };
  const capacityLimit = laneGap === 0 && staffGap === 0 && loadAvg >= 90;

  return {
    port_cd: Number(port.portCd),
    date: selectedDate,
    readiness_score: readiness,
    risk_level: riskLevel,
    mission_status:
      riskLevel === "green" ? "Ready" : riskLevel === "amber" ? "Tight" : "Critical",
    mission_status_ar:
      riskLevel === "green" ? "جاهز" : riskLevel === "amber" ? "ضغط" : "حرج",
    peak_hour: peakByStage[bottleneck.id] ?? "16:00",
    bottleneck_stage: bottleneck.id,
    lane_current: laneCurrent,
    lane_needed: laneNeeded,
    staff_current: staffCurrent,
    staff_needed: staffNeeded,
    capacity_limit: capacityLimit,
    stages: stages.map((stage) => ({
      ...stage,
      is_bottleneck: stage.id === bottleneck.id,
    })),
    shifts: shifts.map((shift, index): QmoShiftReadiness => {
      const shiftLoad = Math.max(shift.operationalLoad, shift.utilizationPercent);
      const neededStaff = Math.max(shift.totalEmployees, Math.ceil(shift.totalEmployees * Math.max(1, shiftLoad / 78)));
      const neededLanes = Math.max(shift.activeLanes, Math.ceil(shift.activeLanes * Math.max(1, shiftLoad / 78)));
      const shiftScore = clamp(round(100 - Math.max(0, shiftLoad - 66) * 1.2), 36, 99);
      return {
        shift_id: shift.shiftId,
        name: shift.shiftNameEn || `Shift ${index + 1}`,
        name_ar: shift.shiftName || `الوردية ${index + 1}`,
        readiness_score: shiftScore,
        utilization: clamp(round(shiftLoad), 0, 100),
        current_staff: shift.totalEmployees,
        needed_staff: neededStaff,
        current_lanes: shift.activeLanes,
        needed_lanes: neededLanes,
        risk_level: riskFromShiftStatus(shift.statusColor),
        start_time: shift.startTime,
        end_time: shift.endTime,
      };
    }),
    actions: buildFallbackActions({ laneGap, staffGap, capacityLimit }),
    source: "fallback",
  };
}

function buildFallbackActions({
  laneGap,
  staffGap,
  capacityLimit,
}: {
  laneGap: number;
  staffGap: number;
  capacityLimit: boolean;
}): QmoActionCard[] {
  return [
    {
      key: "open_additional_lanes",
      priority: laneGap > 0 ? 1 : 4,
      state: laneGap > 0 ? "recommended" : "done",
      value: laneGap,
    },
    {
      key: "reassign_staff",
      priority: staffGap > 0 ? 2 : 5,
      state: staffGap > 0 ? "recommended" : "done",
      value: Math.min(staffGap, 8),
    },
    {
      key: "add_staff",
      priority: staffGap > 8 ? 1 : staffGap > 0 ? 3 : 5,
      state: staffGap > 8 ? "recommended" : staffGap > 0 ? "watch" : "done",
      value: staffGap,
    },
    {
      key: "physical_capacity_limit",
      priority: capacityLimit ? 1 : 5,
      state: capacityLimit ? "blocked" : "watch",
    },
    {
      key: "already_at_capacity",
      priority: laneGap === 0 && staffGap === 0 ? 1 : 5,
      state: laneGap === 0 && staffGap === 0 ? "done" : "watch",
    },
  ];
}

function numberOr(value: number | null | undefined, fallback: number): number {
  return Number.isFinite(value) ? Number(value) : fallback;
}

function apiRiskToBoard(risk: string | null | undefined, fallback: QmoRiskLevel): QmoRiskLevel {
  const key = (risk ?? "").toLowerCase();
  if (key === "high" || key === "critical" || key === "red") return "red";
  if (key === "medium" || key === "moderate" || key === "amber" || key === "yellow") return "amber";
  if (key === "low" || key === "green" || key === "normal") return "green";
  return fallback;
}

function priorityRank(priority: string | null | undefined, index: number): number {
  const key = (priority ?? "").toLowerCase();
  if (key.includes("critical") || key.includes("high") || key === "p1") return 1;
  if (key.includes("medium") || key === "p2") return 2;
  if (key.includes("low") || key === "p3") return 4;
  return index + 2;
}

function actionKeyFromRecommendation(rec: QmoRecommendation): QmoActionKey {
  const text = `${rec.title} ${rec.action ?? ""} ${rec.reason ?? ""}`.toLowerCase();
  if (text.includes("capacity") || text.includes("limit")) return "physical_capacity_limit";
  if (text.includes("lane") || text.includes("مسار")) return "open_additional_lanes";
  if (text.includes("reassign") || text.includes("move") || text.includes("redistribute")) return "reassign_staff";
  if (text.includes("staff") || text.includes("employee") || text.includes("موظ")) return "add_staff";
  return "reassign_staff";
}

function recommendationsToActions(recommendations: QmoRecommendation[]): QmoActionCard[] {
  return recommendations.map((rec, index) => {
    const key = actionKeyFromRecommendation(rec);
    const risk = apiRiskToBoard(rec.riskLevel, "green");
    const value = key === "open_additional_lanes"
      ? rec.extraLanes
      : key === "add_staff" || key === "reassign_staff"
        ? rec.extraEmployees
        : undefined;
    return {
      key,
      priority: priorityRank(rec.priority, index),
      state: risk === "red" ? "recommended" : risk === "amber" ? "watch" : "done",
      value,
      label: rec.title,
    };
  });
}

function normalizeApiBoard(
  apiBoard: QmoApiResourceBoardResponse,
  fallback: QmoBoardModel,
): QmoBoardModel | null {
  if (!apiBoard.hasQmoData) return null;

  const apiStages = apiBoard.stagePipeline ?? [];
  const apiShifts = apiBoard.shiftSummary ?? [];
  const apiRecommendations = apiBoard.topRecommendations ?? [];
  const readiness = clamp(round(numberOr(apiBoard.readinessScore, fallback.readiness_score)), 0, 100);
  const risk = apiRiskToBoard(apiBoard.riskLevel, riskFromScore(readiness));
  const laneCurrent = round(numberOr(apiBoard.currentLanes, fallback.lane_current));
  const laneNeeded = Math.max(
    laneCurrent,
    round(numberOr(apiBoard.neededLanes, apiBoard.extraLanes != null ? laneCurrent + apiBoard.extraLanes : fallback.lane_needed)),
  );
  const staffCurrent = round(numberOr(apiBoard.currentEmployees, fallback.staff_current));
  const staffNeeded = Math.max(
    staffCurrent,
    round(numberOr(apiBoard.neededEmployees, apiBoard.extraEmployees != null ? staffCurrent + apiBoard.extraEmployees : fallback.staff_needed)),
  );
  const utilization = clamp(round(numberOr(apiBoard.utilizationPct, avg(fallback.stages.map((stage) => stage.utilization)))));
  const peakHour = apiBoard.peakHour != null
    ? `${String(Math.max(0, Math.min(23, Math.floor(apiBoard.peakHour)))).padStart(2, "0")}:00`
    : fallback.peak_hour;
  const bottleneckLabel = apiBoard.bottleneckStage || apiBoard.bottleneckType || fallback.bottleneck_stage;

  const stages = apiStages.length
    ? apiStages.map((stage, index): QmoStagePressure => {
      const def = STAGE_DEFS[index] ?? STAGE_DEFS[0];
      const id = (stage.stageName || def.id).toLowerCase().replace(/\s+/g, "_");
      const currentLanes = numberOr(stage.currentLanes, def ? fallback.stages[index]?.current_lanes ?? 1 : 1);
      const neededLanes = Math.max(currentLanes, numberOr(stage.neededLanes, stage.extraLanes != null ? currentLanes + stage.extraLanes : currentLanes));
      const currentStaff = numberOr(stage.currentEmployees, fallback.stages[index]?.current_staff ?? 1);
      const neededStaff = Math.max(currentStaff, numberOr(stage.neededEmployees, stage.extraEmployees != null ? currentStaff + stage.extraEmployees : currentStaff));
      const stageUtil = clamp(round(numberOr(stage.utilizationPct, stage.waitP90Min != null ? 55 + stage.waitP90Min : utilization)));
      return {
        id,
        name: stage.stageName || def.labelEn,
        name_ar: stage.stageName || def.labelAr,
        utilization: stageUtil,
        current_lanes: round(currentLanes),
        needed_lanes: round(neededLanes),
        current_staff: round(currentStaff),
        needed_staff: round(neededStaff),
        is_bottleneck: Boolean(
          bottleneckLabel &&
          (stage.stageName?.toLowerCase() === bottleneckLabel.toLowerCase() ||
            stage.bottleneckType?.toLowerCase() === bottleneckLabel.toLowerCase()),
        ),
      };
    })
    : fallback.stages;

  const shifts = apiShifts.length
    ? apiShifts.map((shift, index): QmoShiftReadiness => {
      const shiftLoad = clamp(round(numberOr(shift.operationalLoad, numberOr(shift.utilizationPercent, utilization))));
      const staff = round(numberOr(shift.totalEmployees, fallback.shifts[index]?.current_staff ?? 1));
      const lanes = round(numberOr(shift.activeLanes, fallback.shifts[index]?.current_lanes ?? 1));
      return {
        shift_id: shift.shiftId || `shift-${index + 1}`,
        name: shift.shiftNameEn || shift.shiftName || `Shift ${index + 1}`,
        name_ar: shift.shiftName || shift.shiftNameEn || `الوردية ${index + 1}`,
        readiness_score: clamp(round(100 - Math.max(0, shiftLoad - 66) * 1.2), 36, 99),
        utilization: shiftLoad,
        current_staff: staff,
        needed_staff: Math.max(staff, Math.ceil(staff * Math.max(1, shiftLoad / 78))),
        current_lanes: lanes,
        needed_lanes: Math.max(lanes, Math.ceil(lanes * Math.max(1, shiftLoad / 78))),
        risk_level: riskFromShiftStatus(shift.statusColor),
        start_time: shift.startTime,
        end_time: shift.endTime,
      };
    })
    : fallback.shifts;

  return {
    ...fallback,
    readiness_score: readiness,
    risk_level: risk,
    mission_status: risk === "green" ? "Ready" : risk === "amber" ? "Tight" : "Critical",
    mission_status_ar: risk === "green" ? "جاهز" : risk === "amber" ? "ضغط" : "حرج",
    peak_hour: peakHour,
    bottleneck_stage: bottleneckLabel,
    lane_current: laneCurrent,
    lane_needed: laneNeeded,
    staff_current: staffCurrent,
    staff_needed: staffNeeded,
    capacity_limit: laneNeeded <= laneCurrent && staffNeeded <= staffCurrent && utilization >= 90,
    stages,
    shifts,
    actions: recommendationsToActions(apiRecommendations),
    source: "qmo",
  };
}

function completeActions(actions: QmoActionCard[], board: QmoBoardModel): QmoActionCard[] {
  const byKey = new Map(actions.map((action) => [action.key, action]));
  const laneGap = Math.max(0, board.lane_needed - board.lane_current);
  const staffGap = Math.max(0, board.staff_needed - board.staff_current);
  const fallback = buildFallbackActions({
    laneGap,
    staffGap,
    capacityLimit: Boolean(board.capacity_limit),
  });
  return ACTION_ORDER.map((key) => byKey.get(key) ?? fallback.find((action) => action.key === key))
    .filter((action): action is QmoActionCard => Boolean(action))
    .sort((a, b) => a.priority - b.priority || ACTION_ORDER.indexOf(a.key) - ACTION_ORDER.indexOf(b.key));
}

function actionMeta(key: QmoActionKey, isAr: boolean): { label: string; badge: string } {
  const meta: Record<QmoActionKey, { en: string; ar: string; badgeEn: string; badgeAr: string }> = {
    open_additional_lanes: { en: "Open lanes", ar: "فتح مسارات", badgeEn: "LANE", badgeAr: "مسار" },
    reassign_staff: { en: "Reassign", ar: "إعادة توزيع", badgeEn: "MOVE", badgeAr: "نقل" },
    add_staff: { en: "Add staff", ar: "دعم موظفين", badgeEn: "ADD", badgeAr: "دعم" },
    physical_capacity_limit: { en: "Capacity limit", ar: "حد السعة", badgeEn: "LIMIT", badgeAr: "حد" },
    already_at_capacity: { en: "At capacity", ar: "السعة مكتملة", badgeEn: "OK", badgeAr: "جاهز" },
  };
  const item = meta[key];
  return {
    label: isAr ? item.ar : item.en,
    badge: isAr ? item.badgeAr : item.badgeEn,
  };
}

function ActionIcon({ action }: { action: QmoActionKey }) {
  if (action === "open_additional_lanes") {
    return (
      <svg viewBox="0 0 24 24" aria-hidden>
        <path d="M7 3v18M12 3v18M17 3v18" />
        <path d="M4 8h16M4 16h16" />
      </svg>
    );
  }
  if (action === "reassign_staff") {
    return (
      <svg viewBox="0 0 24 24" aria-hidden>
        <circle cx="8" cy="7" r="3" />
        <path d="M3 20c0-3 2.3-5 5-5s5 2 5 5" />
        <path d="M15 7h5m-2-2 2 2-2 2M20 15h-5m2-2-2 2 2 2" />
      </svg>
    );
  }
  if (action === "add_staff") {
    return (
      <svg viewBox="0 0 24 24" aria-hidden>
        <circle cx="10" cy="7" r="3" />
        <path d="M4 20c0-3.2 2.6-5.2 6-5.2s6 2 6 5.2" />
        <path d="M18 7v6M15 10h6" />
      </svg>
    );
  }
  if (action === "physical_capacity_limit") {
    return (
      <svg viewBox="0 0 24 24" aria-hidden>
        <path d="M5 20V7l7-4 7 4v13" />
        <path d="M8 20v-7h8v7M9 9h6" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" aria-hidden>
      <path d="M20 6 9 17l-5-5" />
      <circle cx="12" cy="12" r="9" />
    </svg>
  );
}

function StageIcon({ segment }: { segment: PanelSegment }) {
  if (segment === "truck_in" || segment === "truck_out") {
    return (
      <svg viewBox="0 0 24 24" aria-hidden>
        <path d="M3 8h9v8H3zM12 11h5l3 3v2h-8z" />
        <circle cx="7" cy="17" r="1.8" />
        <circle cx="17" cy="17" r="1.8" />
        {segment === "truck_out" ? <path d="M18 6h3m-1.5-1.5L21 6l-1.5 1.5" /> : <path d="M6 6H3m1.5-1.5L3 6l1.5 1.5" />}
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" aria-hidden>
      <circle cx="10" cy="7" r="3" />
      <path d="M4 20c0-3.2 2.6-5.2 6-5.2s6 2 6 5.2" />
      {segment === "car_out" ? <path d="M16 10h5m-2-2 2 2-2 2" /> : <path d="M8 10H3m2-2-2 2 2 2" />}
    </svg>
  );
}

function MetricIcon({ kind }: { kind: "lane" | "staff" | "peak" }) {
  if (kind === "staff") {
    return (
      <svg viewBox="0 0 24 24" aria-hidden>
        <circle cx="8" cy="8" r="3" />
        <path d="M3 20c0-3 2.4-5 5-5s5 2 5 5" />
        <circle cx="17" cy="9" r="2" />
        <path d="M15 15c2.7.2 5 1.8 5 4" />
      </svg>
    );
  }
  if (kind === "peak") {
    return (
      <svg viewBox="0 0 24 24" aria-hidden>
        <circle cx="12" cy="12" r="8" />
        <path d="M12 7v5l3 2" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" aria-hidden>
      <path d="M7 3v18M12 3v18M17 3v18" />
    </svg>
  );
}

function tokenCells(current: number, needed: number): Array<"on" | "gap"> {
  const total = Math.max(1, needed);
  const visibleTotal = Math.min(12, total);
  const visibleOn = clamp(Math.round((Math.max(0, current) / total) * visibleTotal), 0, visibleTotal);
  return Array.from({ length: visibleTotal }, (_, index) => index < visibleOn ? "on" : "gap");
}

function toStageViews(board: QmoBoardModel): StageView[] {
  return STAGE_DEFS.map((def, index) => {
    const remote = board.stages[index] ?? board.stages.find((stage) =>
      stage.id?.toLowerCase().includes(def.id) || stage.name?.toLowerCase().includes(def.id),
    );
    return {
      id: remote?.id ?? def.id,
      name: remote?.name ?? def.labelEn,
      name_ar: remote?.name_ar ?? def.labelAr,
      utilization: clamp(remote?.utilization ?? 0),
      current_lanes: remote?.current_lanes ?? null,
      needed_lanes: remote?.needed_lanes ?? null,
      current_staff: remote?.current_staff ?? null,
      needed_staff: remote?.needed_staff ?? null,
      is_bottleneck: remote?.is_bottleneck ?? (remote?.id === board.bottleneck_stage),
      segment: stageSegmentFromId(remote?.id ?? def.id, def.segment),
      labelEn: def.labelEn,
      labelAr: def.labelAr,
    };
  });
}

function shiftLabel(shift: QmoShiftReadiness, index: number, isAr: boolean): string {
  return isAr ? `وردية ${index + 1}` : `Shift ${index + 1}`;
}

function compactTime(value: string | null | undefined): string | null {
  if (!value) return null;
  const match = value.match(/\d{1,2}:\d{2}/);
  if (match) return match[0];
  const hour = value.match(/\d{1,2}/);
  return hour ? `${hour[0].padStart(2, "0")}:00` : null;
}

function compactTimeRange(start: string | null | undefined, end: string | null | undefined): string | null {
  const startTime = compactTime(start);
  const endTime = compactTime(end);
  if (!startTime || !endTime) return null;
  return `${startTime}-${endTime}`;
}

export function QmoResourceBoard({
  port,
  state,
  forecastRows,
  selectedDate,
  lang,
  onStageSelect,
}: Props) {
  const isAr = lang === "ar";
  const [remoteBoard, setRemoteBoard] = useState<QmoBoardModel | null>(null);
  const [mode, setMode] = useState<BoardMode>("loading");
  const [expanded, setExpanded] = useState(false);

  const fallbackBoard = useMemo(() => buildFallbackBoard({
    port,
    state,
    forecastRows,
    selectedDate,
  }), [port, state, forecastRows, selectedDate]);

  useEffect(() => {
    let cancelled = false;
    setMode("loading");
    setRemoteBoard(null);
    const portCd = Number(port.portCd);
    if (!Number.isFinite(portCd)) {
      setMode("fallback");
      return;
    }

    fetchQmoResourceBoard({ port_cd: portCd, date: selectedDate })
      .then((apiBoard) => {
        if (cancelled) return;
        const normalized = normalizeApiBoard(apiBoard, fallbackBoard);
        setRemoteBoard(normalized);
        setMode(normalized ? "qmo" : "fallback");
      })
      .catch(() => {
        if (cancelled) return;
        setRemoteBoard(null);
        setMode("fallback");
      });

    return () => {
      cancelled = true;
    };
  }, [port.portCd, selectedDate, fallbackBoard]);

  const board = remoteBoard ?? fallbackBoard;
  const score = clamp(round(board.readiness_score));
  const boardRisk = board.risk_level ?? riskFromScore(score);
  const boardColor = riskColor(boardRisk);
  const laneGap = Math.max(0, board.lane_needed - board.lane_current);
  const staffGap = Math.max(0, board.staff_needed - board.staff_current);
  const stages = toStageViews(board);
  const bottleneck = stages.find((stage) => stage.is_bottleneck) ??
    stages.reduce((top, stage) => stage.utilization > top.utilization ? stage : top, stages[0]);
  const actions = completeActions(board.actions ?? [], board);
  const statusLabel = isAr
    ? (board.mission_status_ar || board.mission_status)
    : board.mission_status;
  const sourceLabel = mode === "qmo"
    ? (isAr ? "بيانات QMO" : "QMO data")
    : mode === "loading"
      ? (isAr ? "تحديث" : "Sync")
      : (isAr ? "تقدير راصد" : "Rased estimate");
  const boardTitle = isAr ? "تحسين إدارة الطوابير" : "Queue Management Optimization";
  const primaryAction = actions.find((action) => action.state === "recommended") ?? actions[0];
  const primaryActionMeta = primaryAction ? actionMeta(primaryAction.key, isAr) : null;
  const primaryActionLabel = primaryAction
    ? (isAr ? (primaryAction.label_ar || primaryActionMeta?.label) : (primaryAction.label || primaryActionMeta?.label))
    : (isAr ? "لا يوجد إجراء عاجل" : "No urgent action");
  const bottleneckName = isAr ? bottleneck.name_ar : bottleneck.name;

  return (
    <section
      className={`rased-qmo-board ${mode === "fallback" ? "is-fallback" : ""} ${expanded ? "is-expanded" : "is-collapsed"}`}
      aria-label={boardTitle}
    >
      <button
        type="button"
        className="rased-qmo-shell-head"
        onClick={() => setExpanded((value) => !value)}
        aria-expanded={expanded}
      >
        <span className="rased-qmo-title-block">
          <span className="rased-qmo-eyebrow">QMO</span>
          <strong>{boardTitle}</strong>
          <span>{sourceLabel}</span>
        </span>
        <span className="rased-qmo-head-score" style={{ color: boardColor }}>
          {formatNum(score, lang)}%
        </span>
        <span className="rased-qmo-chevron" aria-hidden>
          {expanded ? "−" : "+"}
        </span>
      </button>

      <div className="rased-qmo-summary">
        <div
          className="rased-qmo-ring"
          style={{ background: `conic-gradient(${boardColor} ${score * 3.6}deg, rgba(255,255,255,0.08) 0deg)` }}
        >
          <div className="rased-qmo-ring-core">
            <span className="rased-qmo-score">{formatNum(score, lang)}</span>
            <span className="rased-qmo-score-sub">%</span>
          </div>
        </div>
        <div className="rased-qmo-summary-main">
          <span className="rased-qmo-status" style={{ color: boardColor }}>
            <span className="rased-qmo-status-dot" style={{ background: boardColor }} />
            {statusLabel}
          </span>
          <strong>{bottleneckName}</strong>
          <span>{isAr ? "مرحلة الاختناق" : "bottleneck stage"}</span>
        </div>
        <div className="rased-qmo-summary-action">
          <span>{isAr ? "الإجراء التالي" : "next move"}</span>
          <strong>{primaryActionLabel}</strong>
          <small>{isAr ? "ذروة" : "Peak"} {board.peak_hour}</small>
        </div>
      </div>

      {expanded && <div className="rased-qmo-details">
      <div className="rased-qmo-section-title">
        {isAr ? "الفجوة التشغيلية" : "Resource gap"}
      </div>
      <div className="rased-qmo-top">
        <div className="rased-qmo-gap-card">
          <div className="rased-qmo-gap-row">
            <div className="rased-qmo-gap-head">
              <MetricIcon kind="lane" />
              <span>{isAr ? "المسارات" : "Lanes"}</span>
              <strong>{formatNum(board.lane_current, lang)}/{formatNum(board.lane_needed, lang)}</strong>
            </div>
            <div className="rased-qmo-tokens" aria-hidden>
              {tokenCells(board.lane_current, board.lane_needed).map((stateName, index) => (
                <span key={`lane-${index}`} className={`rased-qmo-token is-${stateName}`} />
              ))}
            </div>
          </div>
          <div className="rased-qmo-gap-row">
            <div className="rased-qmo-gap-head">
              <MetricIcon kind="staff" />
              <span>{isAr ? "الموظفون" : "Staff"}</span>
              <strong>{formatNum(board.staff_current, lang)}/{formatNum(board.staff_needed, lang)}</strong>
            </div>
            <div className="rased-qmo-tokens" aria-hidden>
              {tokenCells(board.staff_current, board.staff_needed).map((stateName, index) => (
                <span key={`staff-${index}`} className={`rased-qmo-token is-${stateName}`} />
              ))}
            </div>
          </div>
          <div className="rased-qmo-gap-strip">
            <span className={laneGap > 0 ? "is-hot" : "is-ok"}>{formatNum(laneGap, lang)}</span>
            <span>{isAr ? "فجوة مسار" : "lane gap"}</span>
            <span className={staffGap > 0 ? "is-hot" : "is-ok"}>{formatNum(staffGap, lang)}</span>
            <span>{isAr ? "فجوة موظف" : "staff gap"}</span>
          </div>
        </div>
      </div>

      <div className="rased-qmo-section-title">
        {isAr ? "ضغط المراحل" : "Stage pressure"}
      </div>
      <div className="rased-qmo-pipeline" role="list" aria-label={isAr ? "ضغط المراحل" : "Stage pressure"}>
        {stages.map((stage, index) => {
          const stageRisk = riskFromUtilization(stage.utilization);
          const stageColor = riskColor(stageRisk);
          const isBottleneck = stage.id === bottleneck.id || stage.is_bottleneck;
          return (
            <button
              key={stage.id}
              type="button"
              className={`rased-qmo-stage ${isBottleneck ? "is-bottleneck" : ""}`}
              style={{ borderColor: isBottleneck ? stageColor : undefined }}
              onClick={() => onStageSelect?.(stage.segment)}
              role="listitem"
              aria-label={`${isAr ? stage.name_ar : stage.name}: ${stage.utilization}%`}
            >
              {index < stages.length - 1 && <span className="rased-qmo-stage-link" aria-hidden />}
              <span className="rased-qmo-stage-icon" style={{ color: stageColor }}>
                <StageIcon segment={stage.segment} />
              </span>
              <span
                className="rased-qmo-stage-fill"
                style={{ height: `${clamp(stage.utilization, 8, 100)}%`, background: stageColor }}
                aria-hidden
              />
              <span className="rased-qmo-stage-name">{isAr ? stage.name_ar : stage.name}</span>
              <span className="rased-qmo-stage-load">{formatNum(round(stage.utilization), lang)}%</span>
            </button>
          );
        })}
      </div>

      <div className="rased-qmo-section-title">
        {isAr ? "جاهزية الورديات" : "Shift readiness"}
      </div>
      <div className="rased-qmo-shifts" aria-label={isAr ? "جاهزية الورديات" : "Shift readiness"}>
        {board.shifts.slice(0, 3).map((shift, index) => {
          const shiftScore = clamp(round(shift.readiness_score));
          const shiftRisk = shift.risk_level ?? riskFromScore(shiftScore);
          const shiftColor = riskColor(shiftRisk);
          const shiftTimeRange = compactTimeRange(shift.start_time, shift.end_time);
          return (
            <div key={shift.shift_id || index} className="rased-qmo-shift">
              <div
                className="rased-qmo-shift-ring"
                style={{ background: `conic-gradient(${shiftColor} ${shiftScore * 3.6}deg, rgba(255,255,255,0.08) 0deg)` }}
              >
                <span>{formatNum(shiftScore, lang)}</span>
              </div>
              <div className="rased-qmo-shift-meta">
                <span className="rased-qmo-shift-name">{shiftLabel(shift, index, isAr)}</span>
                <span className="rased-qmo-shift-time">
                  {shiftTimeRange ?? `${formatNum(round(shift.utilization), lang)}%`}
                </span>
              </div>
              <div className="rased-qmo-shift-mini">
                <span>{formatNum(shift.current_lanes, lang)}/{formatNum(shift.needed_lanes, lang)}</span>
                <span>{formatNum(shift.current_staff, lang)}/{formatNum(shift.needed_staff, lang)}</span>
              </div>
            </div>
          );
        })}
      </div>

      <div className="rased-qmo-section-title">
        {isAr ? "أولوية الإجراءات" : "Action priority"}
      </div>
      <div className="rased-qmo-actions" aria-label={isAr ? "أولوية الإجراءات" : "Action priority"}>
        {actions.map((action) => {
          const meta = actionMeta(action.key, isAr);
          const actionLabel = isAr ? (action.label_ar || meta.label) : (action.label || meta.label);
          return (
            <div key={action.key} className={`rased-qmo-action is-${action.state}`}>
              <span className="rased-qmo-action-icon">
                <ActionIcon action={action.key} />
              </span>
              <span className="rased-qmo-action-text">
                <span>{actionLabel}</span>
                {action.value != null && action.value > 0 && <strong>{formatNum(action.value, lang)}</strong>}
              </span>
              <span className="rased-qmo-action-badge">{meta.badge}</span>
            </div>
          );
        })}
      </div>
      </div>}
    </section>
  );
}
