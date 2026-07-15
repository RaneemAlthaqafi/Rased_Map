/**
 * One typed function per backend endpoint. Keep these thin — no caching or
 * transformation here (that lives in queries.ts / domain/transforms.ts).
 */
import { apiFetch } from "./client";
import type {
  DailyTraffic,
  DataStatus,
  EventInfo,
  ForecastPoint,
  HealthStatus,
  HeatmapPoint,
  HourlyForecastPoint,
  LoginResponse,
  PortMeta,
  PortSummary,
  AuthUser,
} from "./types";

// ── Public (no auth) ─────────────────────────────────────────────────────────

export const getHealth = (signal?: AbortSignal) =>
  apiFetch<HealthStatus>("/api/health", { auth: false, signal });

export const getDataStatus = (signal?: AbortSignal) =>
  apiFetch<DataStatus>("/api/data-status", { auth: false, signal });

export const login = (email: string, password: string) =>
  apiFetch<LoginResponse>("/api/auth/login", {
    method: "POST",
    auth: false,
    body: { email, password },
  });

// ── Authenticated ────────────────────────────────────────────────────────────

export const getMe = (signal?: AbortSignal) =>
  apiFetch<AuthUser>("/api/auth/me", { signal });

export const getPorts = (signal?: AbortSignal) =>
  apiFetch<PortMeta[]>("/api/ports", { signal });

export const getPortsSummary = (signal?: AbortSignal) =>
  apiFetch<PortSummary[]>("/api/ports/summary", { signal });

export const getHeatmap = (signal?: AbortSignal) =>
  apiFetch<HeatmapPoint[]>("/api/heatmap", { signal });

export interface TrafficDailyParams {
  port_cd?: number;
  date_from?: string;
  date_to?: string;
  segment?: string;
  limit?: number;
}
export const getTrafficDaily = (params: TrafficDailyParams, signal?: AbortSignal) =>
  apiFetch<DailyTraffic[]>("/api/traffic/daily", { query: { ...params }, signal });

export interface ForecastParams {
  port_cd?: number;
  group?: number;
  date_from?: string;
  date_to?: string;
}
export const getForecast = (params: ForecastParams, signal?: AbortSignal) =>
  apiFetch<ForecastPoint[]>("/api/forecast", { query: { ...params }, signal });

export const getHourlyForecast = (
  params: { port_cd: number; group: number; date: string },
  signal?: AbortSignal,
) => apiFetch<HourlyForecastPoint[]>("/api/forecast/hourly", { query: { ...params }, signal });

export interface EventsParams {
  port_cd: number;
  date?: string;
  date_from?: string;
  date_to?: string;
}
export const getEvents = (params: EventsParams, signal?: AbortSignal) =>
  apiFetch<EventInfo[]>("/api/events", { query: { ...params }, signal });
