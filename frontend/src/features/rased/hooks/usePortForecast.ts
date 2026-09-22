"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useDataVersion } from "./useDataVersion";
import type { PortSeed } from "../data/ports";
import type { DateRange, ForecastSeriesPoint, Timeframe } from "../types";
import {
  fetchEvents,
  fetchForecast,
  type EventInfo,
  type ForecastPoint,
} from "@/lib/api/rased-api";

/**
 * Port forecast data + series builders.
 *
 * Extracted verbatim from the former OperationalPanel so the dashboard's main
 * and secondary charts share one source of truth for the forecast/actual/
 * year-over-year series and the per-date event index. This is the chart DATA
 * logic the refactor must preserve — moved, not rewritten.
 */
export interface UsePortForecastResult {
  forecastRows: ForecastPoint[];
  forecastLoading: boolean;
  /** A port is "operational" only when we have actual forecast values to plot. */
  hasPredictions: boolean;
  prevYearMap: Map<string, number>;
  chartEventsByDate: Map<string, EventInfo[]>;
  /** Merge forecast rows across a set of groups into one daily series. */
  mergedSeries: (groups?: number[]) => ForecastSeriesPoint[];
  /** Restrict a series to the active timeframe's future-only window. */
  windowSeries: (series: ForecastSeriesPoint[]) => ForecastSeriesPoint[];
}

export function usePortForecast({
  port,
  timeframe,
  dateRange,
}: {
  port: PortSeed;
  timeframe: Timeframe;
  dateRange: DateRange | null;
}): UsePortForecastResult {
  const dataVersion = useDataVersion();
  // Forecast rows for this port from the backend (empty when offline or no data).
  const [forecastRows, setForecastRows] = useState<ForecastPoint[]>([]);
  const [forecastLoading, setForecastLoading] = useState(true);
  useEffect(() => {
    let cancelled = false;
    setForecastLoading(true);
    const portCdNum = parseInt(port.portCd, 10);
    if (!Number.isFinite(portCdNum)) { setForecastLoading(false); return; }
    // If the user picked an explicit From/To from the top bar, honour it.
    // Otherwise default to the last ~30 days so a multi-year actuals file
    // doesn't blow up the response.
    let date_from: string;
    let date_to: string | undefined;
    if (dateRange?.from) {
      date_from = dateRange.from;
      date_to = dateRange.to || undefined;
    } else {
      // Look back far enough to cover the selected period (a multi-year file is
      // still capped by the period, so the response stays bounded). Year pulls
      // ~13 months so a full annual view is possible when the data exists.
      const lookbackDays =
        timeframe === "month" ? 38 :
        timeframe === "week" ? 16 : 10;
      const today = new Date();
      const fromD = new Date(today);
      fromD.setUTCDate(today.getUTCDate() - lookbackDays);
      date_from = fromD.toISOString().slice(0, 10);
    }
    fetchForecast({ port_cd: portCdNum, date_from, date_to })
      .then((rows) => { if (!cancelled) { setForecastRows(rows); setForecastLoading(false); } })
      .catch(() => { if (!cancelled) { setForecastRows([]); setForecastLoading(false); } });
    return () => { cancelled = true; };
  }, [port.portCd, timeframe, dateRange?.from, dateRange?.to, dataVersion]);

  const chartEventRange = useMemo(() => {
    const dates = forecastRows.map((row) => row.date)
      .filter(Boolean)
      .sort((a, b) => a.localeCompare(b));
    if (dates.length === 0) return null;
    return { from: dates[0], to: dates[dates.length - 1] };
  }, [forecastRows]);
  const [chartEvents, setChartEvents] = useState<EventInfo[]>([]);
  useEffect(() => {
    let cancelled = false;
    const portCdNum = parseInt(port.portCd, 10);
    if (!Number.isFinite(portCdNum) || !chartEventRange) return;

    fetchEvents({
      port_cd: portCdNum,
      date_from: chartEventRange.from,
      date_to: chartEventRange.to,
    })
      .then((items) => {
        if (!cancelled) setChartEvents(items);
      })
      .catch(() => {
        if (!cancelled) setChartEvents([]);
      });
    return () => {
      cancelled = true;
    };
  }, [port.portCd, chartEventRange?.from, chartEventRange?.to, dataVersion]);
  const chartEventsByDate = useMemo(() => {
    const map = new Map<string, EventInfo[]>();
    chartEvents.forEach((event) => {
      const key = event.date;
      if (!key) return;
      const bucket = map.get(key) ?? [];
      bucket.push(event);
      map.set(key, bucket);
    });
    return map;
  }, [chartEvents]);

  // Year-over-year baseline: fetch the FULL actuals history for this port
  // (no date filter), then index every actual by (group, MM-DD). For each
  // calendar slot we keep the most recent year that is strictly before the
  // dates currently being viewed — that is "previous year" in practice even
  // when the file only goes back a year or two.
  const [prevYearMap, setPrevYearMap] = useState<Map<string, number>>(new Map());
  useEffect(() => {
    let cancelled = false;
    setPrevYearMap(new Map());
    const portCdNum = parseInt(port.portCd, 10);
    if (!Number.isFinite(portCdNum)) return;

    fetchForecast({ port_cd: portCdNum })
      .then((rows) => {
        if (cancelled) return;
        // Reference year: the latest year visible in the current window. Any
        // actual from a strictly earlier year is a candidate for "last year".
        const refYears = rows
          .map((r) => parseInt(r.date.slice(0, 4), 10))
          .filter((y) => Number.isFinite(y));
        const refYear = refYears.length ? Math.max(...refYears) : new Date().getUTCFullYear();

        // Per (group, MM-DD): pick the most recent actual whose year < refYear.
        const best = new Map<string, { year: number; actual: number }>();
        rows.forEach((r) => {
          if (r.actual == null) return;
          const yr = parseInt(r.date.slice(0, 4), 10);
          if (!Number.isFinite(yr) || yr >= refYear) return;
          const key = `${r.group}|${r.date.slice(5)}`; // "g|MM-DD"
          const cur = best.get(key);
          if (!cur || yr > cur.year) best.set(key, { year: yr, actual: r.actual });
        });

        const map = new Map<string, number>();
        best.forEach((v, k) => map.set(k, v.actual));
        setPrevYearMap(map);
      })
      .catch(() => { if (!cancelled) setPrevYearMap(new Map()); });
    return () => { cancelled = true; };
  }, [port.portCd, dataVersion]);

  const hasPredictions = forecastRows.some((r) => r.predicted != null);

  // Restrict a chart series to the active timeframe window. When the user has
  // set an explicit From/To range from the top bar, that range owns the chart
  // entirely and we skip the timeframe slicing.
  const windowSeries = useCallback(
    (series: ForecastSeriesPoint[]): ForecastSeriesPoint[] => {
      if (dateRange?.from) return series; // backend already filtered by range
      // FUTURE-ONLY horizon: the operational chart starts at TODAY and looks
      // forward (Week = today + next 6, Month = today + next 29). Historical days
      // are intentionally hidden — they're only kept for internal calculations.
      const win = timeframe === "month" ? 30 : timeframe === "week" ? 7 : 1;
      const todayStr = new Date().toISOString().slice(0, 10);
      let startIdx = series.findIndex((s) => s.date >= todayStr);
      // No future data at all → fall back to the most recent window so the chart
      // isn't blank (still no fabricated points).
      if (startIdx < 0) startIdx = Math.max(0, series.length - win);
      return series.slice(startIdx, Math.min(series.length, startIdx + win));
    },
    [timeframe, dateRange?.from],
  );

  // Merge forecast rows across any set of groups into a single daily series
  // (summing predicted + actual per date).
  const mergedSeries = useCallback(
    (groups?: number[]): ForecastSeriesPoint[] => {
      const filtered = groups && groups.length
        ? forecastRows.filter((r) => groups.includes(r.group))
        : forecastRows;
      if (filtered.length === 0) return [];
      const byDate = new Map<string, {
        pred: number; act: number; py: number;
        hasPred: boolean; hasAct: boolean; hasPY: boolean;
        portCd: number;
      }>();
      filtered.forEach((r) => {
        const bucket = byDate.get(r.date) ?? {
          pred: 0, act: 0, py: 0,
          hasPred: false, hasAct: false, hasPY: false,
          portCd: r.port_cd,
        };
        if (r.predicted != null) { bucket.pred += r.predicted; bucket.hasPred = true; }
        if (r.actual != null) { bucket.act += r.actual; bucket.hasAct = true; }
        // Year-over-year: same MM-DD, same group.
        const monthDay = r.date.slice(5);
        const py = prevYearMap.get(`${r.group}|${monthDay}`);
        if (py != null) { bucket.py += py; bucket.hasPY = true; }
        byDate.set(r.date, bucket);
      });
      const todayStr = new Date().toISOString().slice(0, 10);
      return Array.from(byDate.entries())
        .sort((a, b) => a[0].localeCompare(b[0]))
        .map(([date, v]) => ({
          portCd: String(v.portCd),
          date,
          predictedVehicles: v.hasPred ? Math.round(v.pred) : 0,
          predictedPassengers: v.hasPred ? Math.round(v.pred) : 0,
          predictedTrucks: v.hasPred ? Math.round(v.pred) : 0,
          congestionEstimate: 50,
          isToday: date === todayStr,
          isPrediction: date >= todayStr,
          actualVehicles: v.hasAct ? Math.round(v.act) : undefined,
          prevYearActual: v.hasPY ? Math.round(v.py) : undefined,
        }));
    },
    [forecastRows, prevYearMap],
  );

  return {
    forecastRows,
    forecastLoading,
    hasPredictions,
    prevYearMap,
    chartEventsByDate,
    mergedSeries,
    windowSeries,
  };
}
