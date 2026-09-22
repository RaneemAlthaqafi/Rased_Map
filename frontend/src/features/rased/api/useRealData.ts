/**
 * API-first data hook. Tries the backend for real uploaded data; falls back to
 * the deterministic simulation when the backend is unreachable or has no data.
 *
 * The hook polls /api/health once on mount. If data_loaded === true it switches
 * all downstream consumers to API-backed data. Otherwise the simulation layer
 * kicks in transparently.
 */
"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useDataVersion } from "../hooks/useDataVersion";
import {
  checkHealth,
  fetchDailyTraffic,
  fetchHeatmap,
  fetchPortSummaries,
  type DailyTraffic,
  type HeatmapPoint,
  type PortSummary,
} from "@/lib/api/rased-api";
import { getRasedAuthUser } from "@/lib/auth/rased-auth";
import { PORT_SEEDS, type PortSeed } from "../data/ports";
import { congestionLevelFromScore, congestionScoreFromCapacityUtilization, congestionScoreFromDemand } from "../lib/congestion";
import { snapshotsAll, generateRecentDailyCards, generateForecast30d, generateSnapshot, generateResourceAllocation } from "../sim/simulator";
import type {
  CongestionLevel,
  DailyTrafficCard,
  ForecastSeriesPoint,
  PortOperationalState,
  PortTrafficSnapshot,
  Timeframe,
} from "../types";

// ── Helpers ──────────────────────────────────────────────────────────────────

function volumeToCongestion(vol: number, avgVol: number, peakVol?: number | null): { score: number; level: CongestionLevel } {
  const score = congestionScoreFromDemand(vol, avgVol, peakVol);
  const level = congestionLevelFromScore(score);
  return { score, level };
}

function apiPortToSnapshot(ps: PortSummary, globalAvgVol: number, congestionScoreOverride?: number): PortTrafficSnapshot {
  // Prefer today's predicted values (forecast schema). Fall back to averages,
  // then to legacy avg_daily_volume — never the 1.8×/0.3× multipliers anymore.
  const todayPax = ps.today_predicted_passenger ?? ps.passenger_avg_daily ?? 0;
  const todayCargo = ps.today_predicted_cargo ?? ps.cargo_avg_daily ?? 0;
  const hasRealSplits = (ps.today_predicted_passenger != null) || (ps.passenger_avg_daily != null);

  // If we have real splits, use them. Otherwise fall back to the legacy
  // single-volume formulas (only relevant for the legacy schema with VOLUME).
  const passengers = hasRealSplits ? Math.round(todayPax) : Math.round(ps.avg_daily_volume * 0.7);
  const trucks = hasRealSplits ? Math.round(todayCargo) : Math.round(ps.avg_daily_volume * 0.3);
  const totalDaily = hasRealSplits ? (todayPax + todayCargo) : ps.avg_daily_volume;
  // Inbound vs outbound: in the new schema we don't have a directional split
  // at the snapshot level, so we keep the historical 48/52 estimate but it
  // applies to the *real* daily total, not an inflated multiple.
  const inboundVehicles = Math.round(totalDaily * 0.48);
  const outboundVehicles = Math.round(totalDaily * 0.52);

  const normalDaily = (ps.normal_daily_volume ?? ps.avg_daily_volume) || (totalDaily > 0 ? totalDaily : globalAvgVol);
  const capacityDaily = ps.capacity_daily_volume ?? ps.max_daily_volume;
  const capacityScore = congestionScoreFromCapacityUtilization(ps.capacity_utilization_pct);
  const congestionScore = congestionScoreOverride ?? capacityScore ?? volumeToCongestion(totalDaily, normalDaily, capacityDaily).score;
  const congestionLevel = congestionLevelFromScore(congestionScore);
  const maxVol = Math.max(...PORT_SEEDS.map((p) => p.historicalDailyBaseline), 1);

  return {
    portCd: String(ps.port_cd),
    timestamp: new Date().toISOString(),
    inboundVehicles,
    outboundVehicles,
    passengers,
    cars: Math.round(passengers * 0.85),
    trucks,
    congestionScore,
    congestionLevel,
    heatIntensity: Math.min(1, totalDaily / maxVol),
    activeVehicleVisuals: Math.min(6, Math.max(1, Math.round(totalDaily / 500))),
    lastUpdatedAt: new Date().toISOString(),
    todayActualPassengers: ps.today_actual_passenger ?? null,
    todayActualCargo: ps.today_actual_cargo ?? null,
    isReal: hasRealSplits,
    todayDate: ps.today_date ?? undefined,
  };
}

const AR_WEEKDAY = ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];
const EN_WEEKDAY = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

function apiDailyToCard(d: DailyTraffic, avgVol: number): DailyTrafficCard {
  const date = new Date(d.date + "T00:00:00Z");
  const today = new Date().toISOString().slice(0, 10);
  const cong = volumeToCongestion(d.volume, avgVol);
  const isFuture = d.date >= today;
  return {
    portCd: String(d.port_cd),
    date: d.date,
    weekdayLabel: AR_WEEKDAY[date.getUTCDay()],
    weekdayLabelEn: EN_WEEKDAY[date.getUTCDay()],
    inboundSummary: Math.round(d.volume * 0.48),
    outboundSummary: Math.round(d.volume * 0.52),
    passengerSummary: Math.round(d.volume * 1.8),
    trucksSummary: Math.round(d.volume * 0.3),
    carsSummary: Math.round(d.volume * 0.7),
    predictedTotal: Math.round(d.volume),
    actualTotal: isFuture ? 0 : Math.round(d.volume),
    congestionLevel: cong.level,
    congestionScore: cong.score,
    isToday: d.date === today,
    isWeekend: date.getUTCDay() === 5 || date.getUTCDay() === 6,
    isPrediction: isFuture,
    bucket: "day",
  };
}

function apiDailyToForecast(d: DailyTraffic, avgVol: number): ForecastSeriesPoint {
  const today = new Date().toISOString().slice(0, 10);
  const isFuture = d.date >= today;
  const cong = volumeToCongestion(d.volume, avgVol);
  return {
    portCd: String(d.port_cd),
    date: d.date,
    predictedVehicles: Math.round(d.volume),
    predictedPassengers: Math.round(d.volume * 1.8),
    predictedTrucks: Math.round(d.volume * 0.3),
    congestionEstimate: cong.score,
    isToday: d.date === today,
    isPrediction: isFuture,
    actualVehicles: isFuture ? undefined : Math.round(d.volume),
  };
}

// ── Exported hook ────────────────────────────────────────────────────────────

function userAllowedPortSet(): Set<string> | null {
  const user = getRasedAuthUser();
  if (!user || user.role === "admin" || user.scope === "all") return null;
  const allowed = user.allowed_port_cds ?? (user.port_cd != null ? [user.port_cd] : []);
  return new Set(allowed.map((value) => String(value)));
}

export function useRealData() {
  const dataVersion = useDataVersion();
  const [allowedPorts] = useState<Set<string> | null>(() => userAllowedPortSet());
  const [backendReady, setBackendReady] = useState(false);
  const [checking, setChecking] = useState(true);
  const [apiSnapshots, setApiSnapshots] = useState<PortTrafficSnapshot[] | null>(null);
  const [apiHeatPoints, setApiHeatPoints] = useState<[number, number, number][] | null>(null);
  const [portSummaryMap, setPortSummaryMap] = useState<Map<number, PortSummary>>(new Map());

  // Check backend once on mount.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const h = await checkHealth();
        if (cancelled) return;
        if (h.data_loaded) {
          setBackendReady(true);
          // Fetch summaries for snapshot derivation.
          const summaries = await fetchPortSummaries();
          const map = new Map<number, PortSummary>();
          summaries.forEach((s) => {
            const key = s.port_cd;
            const existing = map.get(key);
            // Merge segments: pick the one with highest volume.
            if (!existing || s.total_volume > existing.total_volume) {
              map.set(key, s);
            }
          });
          if (!cancelled) setPortSummaryMap(map);

          // Derive snapshots from summaries.
          const deduped = summaries.filter((s) => !map.has(s.port_cd) || map.get(s.port_cd) === s);
          const globalAvgVol = deduped.length > 0
            ? deduped.reduce((acc, s) => acc + s.avg_daily_volume, 0) / deduped.length
            : 1;
          const snaps: PortTrafficSnapshot[] = deduped.map((s) =>
            apiPortToSnapshot(s, globalAvgVol)
          );
          if (!cancelled) setApiSnapshots(snaps);

          // Heatmap from API.
          const hp = await fetchHeatmap();
          if (!cancelled) setApiHeatPoints(hp.map((p) => [p.latitude, p.longitude, p.intensity]));
        }
      } catch {
        // Backend unreachable — stay on simulation.
      } finally {
        if (!cancelled) setChecking(false);
      }
    })();
    return () => { cancelled = true; };
  }, [dataVersion]);

  // Snapshots: real or simulated.
  const snapshots = useMemo(() => {
    const base = apiSnapshots && apiSnapshots.length > 0 ? apiSnapshots : snapshotsAll();
    return allowedPorts ? base.filter((snapshot) => allowedPorts.has(snapshot.portCd)) : base;
  }, [allowedPorts, apiSnapshots]);

  // Ports: always from seed (coordinates are authoritative there).
  const ports = useMemo(
    () => (allowedPorts ? PORT_SEEDS.filter((port) => allowedPorts.has(port.portCd)) : PORT_SEEDS),
    [allowedPorts],
  );

  // Build operational state: real daily traffic if backend ready, else simulation.
  const buildState = useCallback(
    async (
      portCd: string,
      timeframe: Timeframe,
      selectedDate: string
    ): Promise<PortOperationalState | null> => {
      const port = PORT_SEEDS.find((p) => p.portCd === portCd);
      if (!port) return null;
      if (allowedPorts && !allowedPorts.has(portCd)) return null;

      if (backendReady) {
        try {
          const portCdNum = parseInt(portCd, 10);
          const summary = portSummaryMap.get(portCdNum);
          const avgVol = summary?.avg_daily_volume ?? 500;

          // Fetch last 90 days + whatever's available.
          const daily = await fetchDailyTraffic({
            port_cd: portCdNum,
            limit: 500,
          });

          const recentDays = daily.map((d) => apiDailyToCard(d, avgVol));
          const forecast30d = daily.slice(-30).map((d) => apiDailyToForecast(d, avgVol));

          const snap = apiSnapshots?.find((s) => s.portCd === portCd)
            ?? generateSnapshot(port);

          // When daily traffic is empty (forecast-only schema has no VOLUME),
          // fall back to simulation for forecast30d so SegmentCards have data.
          if (forecast30d.length === 0) {
            const { buildOperationalState } = await import("../sim/simulator");
            const sim = await buildOperationalState(portCd, timeframe, selectedDate);
            return {
              portCd,
              selectedTimeframe: timeframe,
              selectedDate,
              snapshot: snap,
              forecast30d: sim?.forecast30d ?? [],
              recentDays: sim?.recentDays ?? [],
              resources: generateResourceAllocation(port, selectedDate),
            };
          }

          return {
            portCd,
            selectedTimeframe: timeframe,
            selectedDate,
            snapshot: snap,
            forecast30d,
            recentDays,
            resources: generateResourceAllocation(port, selectedDate),
          };
        } catch {
          // Fall through to simulation.
        }
      }

      // Simulation fallback.
      const { buildOperationalState } = await import("../sim/simulator");
      return buildOperationalState(portCd, timeframe, selectedDate);
    },
    [allowedPorts, backendReady, portSummaryMap, apiSnapshots]
  );

  return {
    /** True while checking the backend. */
    checking,
    /** True if the backend has real uploaded data. */
    backendReady,
    /** Port seed data (always from the authoritative local list). */
    ports,
    /** Live snapshots (API-derived or simulated). */
    snapshots,
    /** Heatmap points override (null = let the map derive from snapshots). */
    apiHeatPoints,
    /** Build per-port operational state (async — fetches from API if available). */
    buildState,
  };
}
