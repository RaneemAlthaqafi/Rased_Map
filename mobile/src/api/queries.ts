/**
 * TanStack Query hooks. Stable, structured query keys; foreground-only polling
 * for the freshness signals (health + data-status).
 */
import { useQuery } from "@tanstack/react-query";

import * as api from "./endpoints";
import type { EventsParams, ForecastParams, TrafficDailyParams } from "./endpoints";

export const queryKeys = {
  health: ["health"] as const,
  dataStatus: ["data-status"] as const,
  me: ["me"] as const,
  ports: ["ports"] as const,
  portsSummary: ["ports", "summary"] as const,
  heatmap: ["heatmap"] as const,
  traffic: (p: TrafficDailyParams) =>
    ["traffic", p.port_cd ?? null, p.date_from ?? null, p.date_to ?? null, p.segment ?? null, p.limit ?? null] as const,
  forecast: (p: ForecastParams) =>
    ["forecast", p.port_cd ?? null, p.group ?? null, p.date_from ?? null, p.date_to ?? null] as const,
  hourly: (port_cd: number, group: number, date: string) =>
    ["forecast", "hourly", port_cd, group, date] as const,
  events: (p: EventsParams) =>
    ["events", p.port_cd, p.date ?? null, p.date_from ?? null, p.date_to ?? null] as const,
};

const FRESHNESS_POLL_MS = 45 * 1000; // 30–60s window per plan; foreground only

export function useHealth() {
  return useQuery({
    queryKey: queryKeys.health,
    queryFn: ({ signal }) => api.getHealth(signal),
    refetchInterval: FRESHNESS_POLL_MS,
    refetchIntervalInBackground: false,
  });
}

export function useDataStatus() {
  return useQuery({
    queryKey: queryKeys.dataStatus,
    queryFn: ({ signal }) => api.getDataStatus(signal),
    refetchInterval: FRESHNESS_POLL_MS,
    refetchIntervalInBackground: false,
  });
}

export function usePortsSummary() {
  return useQuery({
    queryKey: queryKeys.portsSummary,
    queryFn: ({ signal }) => api.getPortsSummary(signal),
  });
}

export function useHeatmap() {
  return useQuery({
    queryKey: queryKeys.heatmap,
    queryFn: ({ signal }) => api.getHeatmap(signal),
  });
}

export function useForecast(params: ForecastParams, enabled = true) {
  return useQuery({
    queryKey: queryKeys.forecast(params),
    queryFn: ({ signal }) => api.getForecast(params, signal),
    enabled,
  });
}

export function useTrafficDaily(params: TrafficDailyParams, enabled = true) {
  return useQuery({
    queryKey: queryKeys.traffic(params),
    queryFn: ({ signal }) => api.getTrafficDaily(params, signal),
    enabled,
  });
}

export function useHourlyForecast(
  port_cd: number,
  group: number,
  date: string,
  enabled = true,
) {
  return useQuery({
    queryKey: queryKeys.hourly(port_cd, group, date),
    queryFn: ({ signal }) => api.getHourlyForecast({ port_cd, group, date }, signal),
    enabled,
  });
}

export function useEvents(params: EventsParams, enabled = true) {
  return useQuery({
    queryKey: queryKeys.events(params),
    queryFn: ({ signal }) => api.getEvents(params, signal),
    enabled,
  });
}
