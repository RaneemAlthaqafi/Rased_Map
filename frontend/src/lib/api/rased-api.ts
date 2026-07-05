/**
 * Rased backend API client.
 * Talks to the FastAPI backend for Excel upload, port data, and daily traffic.
 */

/**
 * API base URL.
 *
 * In production all browser-facing traffic goes through the frontend's port
 * (8080). Next.js rewrites `/api/*` to the backend container over the internal
 * Docker network, so we don't expose port 3001 publicly and every device on
 * the LAN can reach the API without extra firewall rules.
 *
 * Override via NEXT_PUBLIC_API_URL if you really do want to call a different
 * backend (e.g. local dev against a remote box).
 */
const API_BASE = process.env.NEXT_PUBLIC_API_URL ?? "";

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
  passenger_avg_daily?: number | null;
  cargo_avg_daily?: number | null;
  today_predicted_passenger?: number | null;
  today_predicted_cargo?: number | null;
  today_actual_passenger?: number | null;
  today_actual_cargo?: number | null;
  today_date?: string | null;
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
  actuals_loaded?: boolean;
  actuals_rows?: number;
  aligned_loaded?: boolean;
  aligned_rows?: number;
  events_loaded?: boolean;
  events_rows?: number;
}

export interface ActualsUploadResult {
  status: string;
  rows_parsed: number;
  values_present: number;
  ports_found: number;
  date_range: string;
}

export interface AlignedUploadResult {
  status: string;
  rows_parsed: number;
  ports_found: number;
  groups_found: number[];
  date_range: string;
  has_ci: boolean;
}

export interface EventInfo {
  date: string;
  country: string;
  name: string;
  type?: string | null;       // Major / Event / Minor
  behavior?: string | null;   // Recurring / One-time / Seasonal
  category?: string | null;   // Religious / Sports / Cultural / ...
}

export interface QmoResourcePayload {
  shiftSummaries: Array<{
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
    operationalLoad: number;
    statusColor: "green" | "amber" | "red";
  }>;
  laneAllocations: Array<{
    laneId: string;
    laneType: "passenger_car" | "truck" | "bus" | "express" | "inspection";
    assignedShift: string;
    forecastLoad: number;
    staffCount: number;
    utilizationPercent: number;
    checkpointAssigned: number;
    xrayAssigned: number;
  }>;
  totalCheckpointStaff: number;
  totalXrayStaff: number;
  totalInspectionResources: number;
}

export interface QmoScenario {
  id: number;
  is_baseline: boolean;
  created_at: string | null;
  has_results: boolean;
}

export interface QmoRunResult {
  scenario_id: number;
  port: string;
  lanes_rows: number;
  vehicle_stage_rows?: number;
  vehicle_level_rows?: number;
  daily_metrics_rows: number;
  shift_summary_rows: number;
  dates_processed: number;
}

export interface QmoLaneResult {
  portName: string;
  laneType: string;
  direction: string;
  stage: string;
  typeTrack: string;
  date: string;
  shift: string;
  hour: number;
  stageVolume: number;
  idealLanes: number;
  lanesToOpen: number;
  employeesAssigned: number;
  availableManpower: number;
  employeeConstrained: string;
  laneCapacity: number;
  vehiclesToWait: number;
  vehiclesNoWait: number;
  utilizationPct: number | null;
  status: string;
  suggestedExtraLanes: number;
  suggestedExtraStaff: number;
}

export interface QmoVehicleStageResult {
  portName: string;
  laneType: string;
  direction: string;
  typeTrack: string;
  stage: string;
  date: string;
  shift: string;
  hour: number;
  vehicleId: string;
  laneId: number | null;
  processTimeSec: number | null;
  maxWaitMin: number | null;
  volume: number | null;
  vehiclesNoWait: number | null;
}

export interface QmoVehicleLevelResult {
  portName: string;
  laneType: string;
  direction: string;
  typeTrack: string;
  date: string;
  shift: string;
  hour: number;
  vehicleId: string;
  totalProcessTimeSec: number | null;
  totalWaitTimeSec: number | null;
  waitTimePct: number | null;
  totalProcessTimeMin: number | null;
  totalWaitTimeMin: number | null;
  maxWaitMin: number | null;
}

export interface QmoPortConfigRow {
  id: number;
  portName: string;
  laneType: string;
  direction: string;
  typeTrack: string;
  stage: string;
  stagePct: number;
  numLanes: number;
  processTimeSec: number;
  maxWaitMin: number;
  lanesPerEmployee: number;
  employeeRole: string | null;
}

export interface QmoEmployeeRow {
  id: number;
  portName: string;
  employeeRole: string;
  shift1: number;
  shift2: number;
  shift3: number;
}

export interface EventsUploadResult {
  status: string;
  rows_parsed: number;
  countries_found: string[];
  date_range: string;
}

export interface HourlyForecastPoint {
  port_cd: number;
  group: number;
  date: string;
  hour: number;
  predicted: number | null;
}

export interface ForecastPoint {
  port_cd: number;
  date: string;
  group: number;           // 1/2/3/4
  direction: "in" | "out";
  segment: "passengers" | "cargo";
  predicted: number | null;
  predicted_lower?: number | null;
  predicted_upper?: number | null;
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

// Tiny in-flight cache for hourly forecasts. Multiple components (the segment
// tab, the day-details panel, sparklines inside it) often fetch the same
// (port, group, date) within milliseconds of each other; this dedupes them
// into a single network round-trip.
const _hourlyCache = new Map<string, { ts: number; promise: Promise<HourlyForecastPoint[]> }>();
const HOURLY_TTL_MS = 30_000;

export async function fetchHourlyForecast(params: {
  port_cd: number;
  group: number;
  date: string;
}): Promise<HourlyForecastPoint[]> {
  const key = `${params.port_cd}|${params.group}|${params.date}`;
  const now = Date.now();
  const hit = _hourlyCache.get(key);
  if (hit && now - hit.ts < HOURLY_TTL_MS) return hit.promise;
  const sp = new URLSearchParams({
    port_cd: String(params.port_cd),
    group: String(params.group),
    date: params.date,
  });
  const promise = fetchJson<HourlyForecastPoint[]>(
    `${API_BASE}/api/forecast/hourly?${sp.toString()}`,
  ).catch((e) => {
    _hourlyCache.delete(key);
    throw e;
  });
  _hourlyCache.set(key, { ts: now, promise });
  return promise;
}

export async function uploadActuals(file: File): Promise<ActualsUploadResult> {
  const form = new FormData();
  form.append("file", file);
  const res = await fetch(`${API_BASE}/api/upload/actuals`, {
    method: "POST",
    body: form,
  });
  if (!res.ok) {
    const body = await res.text().catch(() => res.statusText);
    throw new Error(`Actuals upload failed (${res.status}): ${body}`);
  }
  return res.json();
}

export async function uploadAligned(file: File): Promise<AlignedUploadResult> {
  const form = new FormData();
  form.append("file", file);
  const res = await fetch(`${API_BASE}/api/upload/aligned`, {
    method: "POST",
    body: form,
  });
  if (!res.ok) {
    const body = await res.text().catch(() => res.statusText);
    throw new Error(`Aligned upload failed (${res.status}): ${body}`);
  }
  return res.json();
}

export async function uploadEvents(file: File): Promise<EventsUploadResult> {
  const form = new FormData();
  form.append("file", file);
  const res = await fetch(`${API_BASE}/api/upload/events`, {
    method: "POST",
    body: form,
  });
  if (!res.ok) {
    const body = await res.text().catch(() => res.statusText);
    throw new Error(`Events upload failed (${res.status}): ${body}`);
  }
  return res.json();
}

export async function fetchEvents(params: {
  port_cd: number;
  date?: string;
  date_from?: string;
  date_to?: string;
}): Promise<EventInfo[]> {
  const sp = new URLSearchParams({ port_cd: String(params.port_cd) });
  if (params.date) sp.set("date", params.date);
  if (params.date_from) sp.set("date_from", params.date_from);
  if (params.date_to) sp.set("date_to", params.date_to);
  return fetchJson<EventInfo[]>(`${API_BASE}/api/events?${sp.toString()}`);
}

// Diagnostic — returns the integration audit (sources, coverage, gaps).
export async function fetchQmoResources(params?: {
  port_cd?: number;
  port_name?: string;
  date?: string;
  scenario_id?: number;
}): Promise<QmoResourcePayload> {
  const sp = new URLSearchParams();
  if (params?.port_cd != null) sp.set("port_cd", String(params.port_cd));
  if (params?.port_name) sp.set("port_name", params.port_name);
  if (params?.date) sp.set("date", params.date);
  if (params?.scenario_id != null) sp.set("scenario_id", String(params.scenario_id));
  const qs = sp.toString();
  return fetchJson<QmoResourcePayload>(`${API_BASE}/api/qmo/resources${qs ? `?${qs}` : ""}`);
}

export async function fetchQmoScenarios(): Promise<QmoScenario[]> {
  return fetchJson<QmoScenario[]>(`${API_BASE}/api/qmo/scenarios`);
}

export async function createQmoScenario(): Promise<QmoScenario> {
  const res = await fetch(`${API_BASE}/api/qmo/scenarios`, { method: "POST" });
  if (!res.ok) throw new Error(`QMO scenario create failed (${res.status}): ${await res.text()}`);
  return res.json();
}

export async function fetchQmoPortConfig(
  scenarioId: number,
  params?: { port_name?: string },
): Promise<QmoPortConfigRow[]> {
  const sp = new URLSearchParams();
  if (params?.port_name) sp.set("port_name", params.port_name);
  const qs = sp.toString();
  return fetchJson<QmoPortConfigRow[]>(
    `${API_BASE}/api/qmo/scenarios/${scenarioId}/port-config${qs ? `?${qs}` : ""}`,
  );
}

export async function updateQmoPortConfig(
  scenarioId: number,
  configId: number,
  payload: Partial<{
    stage_pct: number;
    num_lanes: number;
    process_time_sec: number;
    max_wait_min: number;
    lanes_per_employee: number;
    employee_role: string | null;
  }>,
): Promise<unknown> {
  const res = await fetch(`${API_BASE}/api/qmo/scenarios/${scenarioId}/port-config/${configId}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(`QMO config save failed (${res.status}): ${await res.text()}`);
  return res.json();
}

export async function fetchQmoEmployees(
  scenarioId: number,
  params?: { port_name?: string },
): Promise<QmoEmployeeRow[]> {
  const sp = new URLSearchParams();
  if (params?.port_name) sp.set("port_name", params.port_name);
  const qs = sp.toString();
  return fetchJson<QmoEmployeeRow[]>(
    `${API_BASE}/api/qmo/scenarios/${scenarioId}/employees${qs ? `?${qs}` : ""}`,
  );
}

export async function updateQmoEmployee(
  scenarioId: number,
  employeeId: number,
  payload: Partial<{ shift_1: number; shift_2: number; shift_3: number }>,
): Promise<unknown> {
  const res = await fetch(`${API_BASE}/api/qmo/scenarios/${scenarioId}/employees/${employeeId}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(`QMO employee save failed (${res.status}): ${await res.text()}`);
  return res.json();
}

export async function syncQmoRasedVolume(): Promise<unknown> {
  const res = await fetch(`${API_BASE}/api/qmo/sync/rased-volume`, { method: "POST" });
  if (!res.ok) throw new Error(`QMO sync failed (${res.status}): ${await res.text()}`);
  return res.json();
}

export async function calculateQmoScenario(
  scenarioId: number,
  params?: { port_cd?: number; port_name?: string },
): Promise<QmoRunResult> {
  const sp = new URLSearchParams();
  if (params?.port_cd != null) sp.set("port_cd", String(params.port_cd));
  if (params?.port_name) sp.set("port_name", params.port_name);
  const qs = sp.toString();
  const res = await fetch(`${API_BASE}/api/qmo/scenarios/${scenarioId}/calculate${qs ? `?${qs}` : ""}`, {
    method: "POST",
  });
  if (!res.ok) throw new Error(`QMO calculation failed (${res.status}): ${await res.text()}`);
  return res.json();
}

export async function fetchQmoLanes(
  scenarioId: number,
  portName: string,
  params?: { date?: string; hour?: number; stage?: string; status?: string; limit?: number },
): Promise<QmoLaneResult[]> {
  const sp = new URLSearchParams();
  if (params?.date) sp.set("date", params.date);
  if (params?.hour != null) sp.set("hour", String(params.hour));
  if (params?.stage) sp.set("stage", params.stage);
  if (params?.status) sp.set("status", params.status);
  if (params?.limit != null) sp.set("limit", String(params.limit));
  const qs = sp.toString();
  return fetchJson<QmoLaneResult[]>(
    `${API_BASE}/api/qmo/scenarios/${scenarioId}/results/${encodeURIComponent(portName)}/lanes${qs ? `?${qs}` : ""}`,
  );
}

export async function fetchQmoVehicleStage(
  scenarioId: number,
  portName: string,
  params?: { date?: string; hour?: number; vehicle_id?: string; stage?: string; limit?: number },
): Promise<QmoVehicleStageResult[]> {
  const sp = new URLSearchParams();
  if (params?.date) sp.set("date", params.date);
  if (params?.hour != null) sp.set("hour", String(params.hour));
  if (params?.vehicle_id) sp.set("vehicle_id", params.vehicle_id);
  if (params?.stage) sp.set("stage", params.stage);
  if (params?.limit != null) sp.set("limit", String(params.limit));
  const qs = sp.toString();
  return fetchJson<QmoVehicleStageResult[]>(
    `${API_BASE}/api/qmo/scenarios/${scenarioId}/results/${encodeURIComponent(portName)}/vehicle-stage${qs ? `?${qs}` : ""}`,
  );
}

export async function fetchQmoVehicleLevel(
  scenarioId: number,
  portName: string,
  params?: { date?: string; hour?: number; vehicle_id?: string; limit?: number },
): Promise<QmoVehicleLevelResult[]> {
  const sp = new URLSearchParams();
  if (params?.date) sp.set("date", params.date);
  if (params?.hour != null) sp.set("hour", String(params.hour));
  if (params?.vehicle_id) sp.set("vehicle_id", params.vehicle_id);
  if (params?.limit != null) sp.set("limit", String(params.limit));
  const qs = sp.toString();
  return fetchJson<QmoVehicleLevelResult[]>(
    `${API_BASE}/api/qmo/scenarios/${scenarioId}/results/${encodeURIComponent(portName)}/vehicle-level${qs ? `?${qs}` : ""}`,
  );
}

export async function fetchDataQuality(): Promise<unknown> {
  return fetchJson(`${API_BASE}/api/debug/data-quality`);
}

// Diagnostic — full data dump (predictions/aligned/actuals).
export async function fetchDataDump(params?: {
  source?: "all" | "predictions" | "aligned" | "actuals";
  port_cd?: number;
  limit?: number;
}): Promise<unknown> {
  const sp = new URLSearchParams();
  if (params?.source) sp.set("source", params.source);
  if (params?.port_cd != null) sp.set("port_cd", String(params.port_cd));
  if (params?.limit != null) sp.set("limit", String(params.limit));
  const qs = sp.toString();
  return fetchJson(`${API_BASE}/api/debug/dump${qs ? `?${qs}` : ""}`);
}

// Diagnostic — full join trace for one (port, group).
export async function fetchIntegrationTrace(port_cd: number, group: number): Promise<unknown> {
  return fetchJson(`${API_BASE}/api/debug/integration-trace?port_cd=${port_cd}&group=${group}`);
}
