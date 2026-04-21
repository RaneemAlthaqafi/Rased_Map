/**
 * Rased backend API client.
 * Talks to the FastAPI backend for Excel upload, port data, and daily traffic.
 */

/**
 * Resolve the backend URL at runtime from the browser's current hostname.
 * This way it works whether the user opens localhost or 127.0.0.1.
 */
const API_BASE =
  typeof window !== "undefined"
    ? (process.env.NEXT_PUBLIC_API_URL || `${window.location.protocol}//${window.location.hostname}:3000`)
    : "http://127.0.0.1:3000";

// ── Types ────────────────────────────────────────────────────────────────────

export interface UploadResult {
  status: string;
  rows_parsed: number;
  ports_found: number;
  date_range: string;
  segments: string[];
}

export interface PortMeta {
  port_cd: number;
  port_name: string;
  latitude: number;
  longitude: number;
  arrival: string;
  departure: string;
  segment: string;
}

export interface PortSummary {
  port_cd: number;
  port_name: string;
  latitude: number;
  longitude: number;
  segment: string;
  arrival: string;
  departure: string;
  total_volume: number;
  avg_daily_volume: number;
  max_daily_volume: number;
  days_count: number;
  date_min: string;
  date_max: string;
}

export interface DailyTraffic {
  port_cd: number;
  date: string;
  volume: number;
  steady_volume: number | null;
  return_volume: number | null;
  tavg: number | null;
  tmin: number | null;
  tmax: number | null;
  wspd: number | null;
  ramadan: number;
  eid_ul_fitr: number;
  eid_ul_adha: number;
  ksa_holiday: number;
  segment: string;
}

export interface HealthStatus {
  status: string;
  data_loaded: boolean;
  rows: number;
  has_forecast?: boolean;
}

export interface ForecastPoint {
  port_cd: number;
  date: string;
  group: number;           // 1/2/3/4
  direction: "in" | "out";
  segment: "passengers" | "cargo";
  predicted: number | null;
  actual: number | null;
}

export interface HeatmapPoint {
  latitude: number;
  longitude: number;
  intensity: number;
}

// ── API Functions ────────────────────────────────────────────────────────────

async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) {
    const body = await res.text().catch(() => res.statusText);
    throw new Error(`API ${res.status}: ${body}`);
  }
  return res.json();
}

export async function checkHealth(): Promise<HealthStatus> {
  return fetchJson<HealthStatus>(`${API_BASE}/api/health`);
}

export async function uploadExcel(file: File): Promise<UploadResult> {
  const form = new FormData();
  form.append("file", file);
  const res = await fetch(`${API_BASE}/api/upload`, {
    method: "POST",
    body: form,
  });
  if (!res.ok) {
    const body = await res.text().catch(() => res.statusText);
    throw new Error(`Upload failed (${res.status}): ${body}`);
  }
  return res.json();
}

export async function fetchPorts(): Promise<PortMeta[]> {
  return fetchJson<PortMeta[]>(`${API_BASE}/api/ports`);
}

export async function fetchPortSummaries(): Promise<PortSummary[]> {
  return fetchJson<PortSummary[]>(`${API_BASE}/api/ports/summary`);
}

export async function fetchDailyTraffic(params?: {
  port_cd?: number;
  date_from?: string;
  date_to?: string;
  segment?: string;
  limit?: number;
}): Promise<DailyTraffic[]> {
  const sp = new URLSearchParams();
  if (params?.port_cd != null) sp.set("port_cd", String(params.port_cd));
  if (params?.date_from) sp.set("date_from", params.date_from);
  if (params?.date_to) sp.set("date_to", params.date_to);
  if (params?.segment) sp.set("segment", params.segment);
  if (params?.limit) sp.set("limit", String(params.limit));
  const qs = sp.toString();
  return fetchJson<DailyTraffic[]>(`${API_BASE}/api/traffic/daily${qs ? `?${qs}` : ""}`);
}

export async function fetchHeatmap(): Promise<HeatmapPoint[]> {
  return fetchJson<HeatmapPoint[]>(`${API_BASE}/api/heatmap`);
}

export async function fetchForecast(params?: {
  port_cd?: number;
  group?: number;
  date_from?: string;
  date_to?: string;
}): Promise<ForecastPoint[]> {
  const sp = new URLSearchParams();
  if (params?.port_cd != null) sp.set("port_cd", String(params.port_cd));
  if (params?.group != null) sp.set("group", String(params.group));
  if (params?.date_from) sp.set("date_from", params.date_from);
  if (params?.date_to) sp.set("date_to", params.date_to);
  const qs = sp.toString();
  return fetchJson<ForecastPoint[]>(`${API_BASE}/api/forecast${qs ? `?${qs}` : ""}`);
}
