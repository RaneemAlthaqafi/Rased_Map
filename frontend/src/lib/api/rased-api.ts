/**
 * Rased backend API client.
 * Talks to the FastAPI backend for Excel upload, port data, and daily traffic.
 */
import { clearRasedAuth, rasedAuthHeaders, redirectToRasedLogin } from "@/lib/auth/rased-auth";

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
const API_BASE = (
  process.env.NEXT_PUBLIC_API_URL ??
  process.env.NEXT_PUBLIC_RASED_BASE_PATH ??
  ""
).replace(/\/+$/, "");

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
  normal_daily_volume?: number | null;
  capacity_daily_volume?: number | null;
  capacity_utilization_pct?: number | null;
  capacity_baseline_type?: "weekday" | "weekend" | string | null;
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
  qmo_lanes_loaded?: boolean;
  qmo_lanes_rows?: number;
  qmo_lanes_date_range?: string;
}

export interface DataStatusChannel {
  loaded: boolean;
  rows: number;
  last_modified: string | null; // ISO timestamp of the active uploaded file
  source: string | null;
  date_range?: string | null;
}

/**
 * /api/data-status — public per-channel freshness contract. The dashboard is
 * upload-based (no streaming feed), so this is the honest source for "how old
 * is what you are looking at".
 */
export interface DataStatusResponse {
  status: string;
  data_version: string;
  server_time: string;
  any_loaded: boolean;
  channels: Record<string, DataStatusChannel>;
}

export interface ActualsUploadResult {
  status: string;
  rows_parsed: number;
  values_present: number;
  ports_found: number;
  date_range: string;
}

/** Receipt returned when a file is stored through the shared ingestion channel
 *  (the auto-detect slot, or a file dropped in a different admin slot). */
export interface IngestReceipt {
  status: string;
  dataset: string;
  rows: number;
  note?: string | null;
}

export function isIngestReceipt(value: unknown): value is IngestReceipt {
  return typeof value === "object" && value !== null && "dataset" in value && "rows" in value;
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
  country_ar?: string | null;
  name_ar?: string | null;
  type_ar?: string | null;
  behavior_ar?: string | null;
  category_ar?: string | null;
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
  owner_user_id?: string | null;
  port_cd?: number | null;
  created_at: string | null;
  has_results: boolean;
}

export interface QmoRunResult {
  scenario_id: number;
  port: string;
  lanes_rows: number;
  daily_metrics_rows: number;
  shift_summary_rows: number;
  dates_processed: number;
  duration_ms?: number;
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
  requiredLanes: number;
  idealLanes: number;
  availableLanes: number;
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

export interface QmoDailyMetricResult {
  laneType: string;
  direction: string;
  typeTrack: string;
  date: string;
  processTimeMedian: number | null;
  processTimeMean: number | null;
  waitTimeMedian: number | null;
  waitTimeMean: number | null;
  waitTimePctMean: number | null;
}

export interface QmoShiftResult {
  laneType: string;
  direction: string;
  date: string;
    shift: string;
    lanesOpen: number | null;
    requiredLanes: number | null;
    availableLanes: number | null;
    laneGap: number | null;
    capacityIssueCount: number | null;
    bottleneckStage: string | null;
    bottleneckLaneType: string | null;
    bottleneckDirection: string | null;
    bottleneckRequiredLanes: number | null;
    bottleneckAvailableLanes: number | null;
    bottleneckLaneGap: number | null;
    employeesAssigned: number | null;
    requiredStaff: number | null;
    availableStaff: number | null;
    staffGap: number | null;
    staffIssueCount: number | null;
    bottleneckRole: string | null;
    bottleneckRequiredStaff: number | null;
    bottleneckAvailableStaff: number | null;
    bottleneckStaffGap: number | null;
    availableManpower: number | null;
  utilizationPct: number | null;
  status: string | null;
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

export interface QmoRosterRuleRow {
  rotationPattern?: "inherit" | "fixed" | "rotate_after_rest";
  id: number;
  employeeId: number;
  portName: string;
  laneType: string;
  jobFamily: string;
  shift1Min: number;
  shift2Min: number;
  shift3Min: number;
  totalEmployees: number | null;
  peakShiftSource?: "volume" | "default";
  onLeaveMin: number | null;
  onLeaveMax: number | null;
  withoutLeaveCount: number | null;
  surplusCount: number;
  productivityPerHour: number | null;
  peakShift: 1 | 2 | 3;
  notes: string | null;
}

export interface QmoRosterSurplusSuggestion {
  ruleId: number;
  portName: string;
  suggestedSurplus: number;
  currentSurplus: number;
  peakShift: 1 | 2 | 3;
  productivityPerEmployee: number | null;
  peakHourVolume: number | null;
  baselineHourlyVolume: number | null;
  reasoning: string;
  needsHumanReview: boolean;
  reviewReasons: string[];
}

export interface QmoRosterPortSettings {
  rotationPattern: "fixed" | "rotate_after_rest";
  cycleStartDate: string;
  portName: string;
  workDays: number;
  restDays: number;
}

export type QmoRosterShiftCode = "D" | "S" | "N" | "REST";

export interface QmoRosterShiftHours {
  "1": { start: number; end: number };
  "2": { start: number; end: number };
  "3": { start: number; end: number };
}

export interface QmoRosterWarning {
  ruleId: number;
  laneType: string;
  jobFamily: string;
  shift: 1 | 2 | 3;
  date: string;
  required: number;
  available: number;
  gap: number;
}

export interface QmoRosterEmployeeRow {
  ruleId: number;
  laneType: string;
  jobFamily: string;
  employeeCode: string;
  assignedShift: 0 | 1 | 2 | 3;
  baseAssignedShift?: 1 | 2 | 3;
  cells: Record<string, QmoRosterShiftCode>;
  restDayOrdinals?: Record<string, number>;
  cellStatuses?: Record<string, "RECALLED" | "COMP_REST" | `OVERTIME:${1 | 2 | 3}` | `OVERLAP:${number}:${number}`>;
  recalledDays?: number;
  compensatoryRestDays?: number;
  overtimeDays?: number;
  maxConsecutiveWorkDays?: number;
  restCompliance?: "balanced" | "pending";
}

export interface QmoRosterDailySummary {
  ruleId: number; laneType: string; jobFamily: string; date: string;
  totalEmployees: number; resting: number; available: number; overtime?: number; minimum: number; surplus: number; shortage: number;
}

export interface QmoRosterGridResponse {
  version?: "legacy" | "overlap_v2" | null;
  dailySummary?: QmoRosterDailySummary[];
  portName: string;
  month: string;
  shiftHours: QmoRosterShiftHours;
  days: string[];
  rows: QmoRosterEmployeeRow[];
  warnings: QmoRosterWarning[];
}

export interface QmoRosterGenerateResponse {
  version?: "legacy" | "overlap_v2";
  portName: string;
  month: string;
  rulesProcessed: number;
  assignmentsCreated: number;
  shiftHours: QmoRosterShiftHours;
  warnings: QmoRosterWarning[];
  demandSource?: "rased_forecast";
}

export interface EventsUploadResult {
  status: string;
  rows_parsed: number;
  countries_found: string[];
  date_range: string;
}

export interface QmoLanesUploadResult {
  status: string;
  rows_parsed: number;
  ports_found: number;
  date_range: string;
  source_file: string;
}

export interface HourlyForecastPoint {
  port_cd: number;
  group: number;
  date: string;
  hour: number;
  predicted: number | null;
  // Shared peak-hour definition (also used by QMO and the shift roster),
  // computed server-side from this same day's hourly values.
  peak_factor: number | null;
  is_peak_hour: boolean | null;
  sustained_peak: boolean | null;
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

export type QmoApiRiskLevel = "unknown" | "low" | "medium" | "high" | string;

export interface QmoShiftSummary {
  shiftId: string;
  shiftName: string;
  shiftNameEn: string;
  startTime?: string | null;
  endTime?: string | null;
  totalEmployees?: number | null;
  activeLanes?: number | null;
  checkpointAllocation?: number | null;
  xrayAllocation?: number | null;
  utilizationPercent?: number | null;
  operationalLoad?: number | null;
  statusColor: "green" | "amber" | "red" | string;
}

export interface QmoStagePipelineItem {
  stageName: string;
  bottleneckType?: string | null;
  currentLanes?: number | null;
  neededLanes?: number | null;
  extraLanes?: number | null;
  currentEmployees?: number | null;
  neededEmployees?: number | null;
  extraEmployees?: number | null;
  utilizationPct?: number | null;
  waitP90Min?: number | null;
  pctWithWait?: number | null;
}

export interface QmoRecommendation {
  title: string;
  action?: string | null;
  priority?: string | null;
  riskLevel: QmoApiRiskLevel;
  stage?: string | null;
  laneType?: string | null;
  direction?: string | null;
  shift?: string | null;
  reason?: string | null;
  impact?: string | null;
  extraLanes?: number | null;
  extraEmployees?: number | null;
}

export interface QmoResourceBoardResponse {
  portName: string;
  sourceFreshness: Record<string, string | null>;
  hasQmoData: boolean;
  readinessScore?: number | null;
  riskLevel: QmoApiRiskLevel;
  peakHour?: number | null;
  peakLaneType?: string | null;
  peakDirection?: string | null;
  bottleneckStage?: string | null;
  bottleneckType?: string | null;
  currentLanes?: number | null;
  neededLanes?: number | null;
  extraLanes?: number | null;
  currentEmployees?: number | null;
  neededEmployees?: number | null;
  extraEmployees?: number | null;
  utilizationPct?: number | null;
  waitP90Min?: number | null;
  pctWithWait?: number | null;
  shiftSummary: QmoShiftSummary[];
  stagePipeline: QmoStagePipelineItem[];
  topRecommendations: QmoRecommendation[];
}

export interface QmoResourceShiftCell {
  shiftId: string;
  shiftName: string;
  shiftNameEn: string;
  timeRange: string;
  hour?: number | null;
  currentLanes?: number | null;
  recommendedLanes?: number | null;
  extraLanes?: number | null;
  currentEmployees?: number | null;
  recommendedEmployees?: number | null;
  extraEmployees?: number | null;
  utilizationPct?: number | null;
  status?: string | null;
}

export interface QmoResourceTableRow {
  rowId?: string | null;
  hour?: number | null;
  direction: string;
  directionAr: string;
  procedure: string;
  procedureAr: string;
  laneType?: string | null;
  shifts: QmoResourceShiftCell[];
}

export interface QmoResourceTableResponse {
  portName: string;
  sourceFreshness: Record<string, string | null>;
  hasQmoData: boolean;
  date: string;
  rows: QmoResourceTableRow[];
}

export interface QmoManualResourceValues {
  passports: number;
  vehicles: number;
  inspection: number;
  cargo: number;
}

export interface QmoManualResourceOverride {
  port_cd: number;
  date: string;
  shift_id: string;
  resources?: QmoManualResourceValues | null;
  rows?: QmoManualResourceRowOverride[];
  notes?: string | null;
  updated_at: string;
}

export interface QmoManualResourceRowOverride {
  rowId: string;
  shiftId: string;
  recommendedEmployees: number;
  recommendedLanes?: number | null;
}

export interface QmoManualResourcesListResponse {
  port_cd: number;
  date: string;
  overrides: QmoManualResourceOverride[];
}

export interface QmoManualResourcesRequest {
  port_cd: number;
  date: string;
  shift_id?: string | null;
  resources?: QmoManualResourceValues | null;
  rows?: QmoManualResourceRowOverride[];
  notes?: string | null;
}

export interface QmoManualResourcesResponse {
  success: boolean;
  message: string;
  override: QmoManualResourceOverride;
  resourceTable?: QmoResourceTableResponse | null;
}

export interface QmoAssistantEvidenceRow {
  portName: string;
  portCode: number;
  date: string;
  direction?: string | null;
  procedure?: string | null;
  laneType?: string | null;
  shift?: string | null;
  currentLanes?: number | null;
  recommendedLanes?: number | null;
  extraLanesNeeded?: number | null;
  currentEmployees?: number | null;
  recommendedEmployees?: number | null;
  extraEmployeesNeeded?: number | null;
  status?: string | null;
  attentionFlag?: string | null;
}

export interface QmoAssistantResponse {
  assistantName: string;
  subtitle: string;
  language: "ar" | "en" | string;
  portName?: string | null;
  portCode?: number | null;
  date?: string | null;
  answer: string;
  recommendation?: string | null;
  usedNumbers: boolean;
  evidence: QmoAssistantEvidenceRow[];
  refused: boolean;
  unavailable: boolean;
  source: string;
}

export interface ActivityTrackPayload {
  event_type: string;
  page_path?: string;
  module?: string;
  status?: string;
  port_cd?: number | null;
  session_id?: string;
  duration_ms?: number | null;
  metadata?: Record<string, unknown>;
}

export interface ActivityEventUser {
  id: string;
  email: string;
  username: string;
  name: string;
  role: string;
  port_cd?: number | null;
  country?: string;
}

export interface ActivityEventResponse {
  id: string;
  occurred_at: string;
  user: ActivityEventUser;
  event_type: string;
  event_label: string;
  status: string;
  page_path: string;
  module: string;
  session_id: string;
  duration_ms?: number | null;
  metadata: Record<string, unknown>;
}

export interface ActivityListResponse {
  items: ActivityEventResponse[];
  next_cursor?: string | null;
}

export interface ActivityMonitoringParams {
  date_from?: string;
  date_to?: string;
  port_cd?: number | string;
  role?: string;
  event_type?: string;
  user?: string;
}

export interface ActivityKpis {
  users_online: number;
  active_sessions: number;
  idle_users: number;
  offline_users: number;
  ports_currently_active: number;
  total_events_today: number;
}

export interface ActivityUserSummary {
  user_id: string;
  email: string;
  username: string;
  name: string;
  role: string;
  port_cd?: number | null;
  country?: string;
  status: "active" | "idle" | "offline" | "inactive" | string;
  last_activity?: string | null;
  minutes_since_last_activity?: number | null;
  session_duration_minutes: number;
  pages_visited: number;
  events_today: number;
  interaction_score: number;
}

export interface ActivityPortSummary {
  port_cd: number;
  last_activity?: string | null;
  minutes_since_last_activity?: number | null;
  events_today: number;
  online_users: number;
  users_count: number;
  health: "active" | "quiet" | string;
}

export interface ActivityEventTypeSummary {
  event_type: string;
  event_label: string;
  count: number;
}

export interface ActivityHeatmapCell {
  weekday: string | number;
  hour: string | number;
  count: number;
}

export interface ActivityInsight {
  severity: "success" | "warning" | "notice" | "neutral" | string;
  title: string;
  body: string;
}

export interface ActivityMonitoringResponse {
  generated_at: string;
  config: Record<string, number>;
  kpis: ActivityKpis;
  users: ActivityUserSummary[];
  ports: ActivityPortSummary[];
  event_types: ActivityEventTypeSummary[];
  heatmap: ActivityHeatmapCell[];
  recent_events: ActivityEventResponse[];
  next_cursor?: string | null;
  insights: ActivityInsight[];
}

// ── API Functions ────────────────────────────────────────────────────────────

function handleUnauthorized(): void {
  clearRasedAuth();
  redirectToRasedLogin();
}

async function rasedFetch(url: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  const authHeaders = rasedAuthHeaders();
  for (const [key, value] of Object.entries(authHeaders)) {
    headers.set(key, value);
  }
  const res = await fetch(url, { ...init, headers });
  if (res.status === 401) handleUnauthorized();
  return res;
}

async function fetchJson<T>(url: string): Promise<T> {
  const res = await rasedFetch(url);
  if (!res.ok) {
    throw new Error(await apiErrorMessage(res, "API"));
  }
  return res.json();
}

type CachedJsonEntry = {
  expiresAt: number;
  promise: Promise<unknown>;
};

const READ_CACHE_TTL_MS = 60_000;
// QMO reads can use a longer TTL because uploadQmoLanes() busts this cache
// explicitly; week/month views fetch up to 31 per-day tables and would churn
// on a very short TTL.
const QMO_READ_CACHE_TTL_MS = 45_000;
const READ_CACHE_MAX = 420;
const _readCache = new Map<string, CachedJsonEntry>();

function setCachedJson(url: string, entry: CachedJsonEntry): void {
  if (_readCache.size >= READ_CACHE_MAX) {
    const oldest = _readCache.keys().next().value;
    if (oldest) _readCache.delete(oldest);
  }
  _readCache.set(url, entry);
}

function clearCachedJsonMatching(match: (url: string) => boolean): void {
  for (const url of _readCache.keys()) {
    if (match(url)) _readCache.delete(url);
  }
}

function clearQmoResourceCache(): void {
  clearCachedJsonMatching((url) => url.includes("/api/qmo/resource-"));
}

async function fetchJsonCached<T>(url: string, ttlMs = READ_CACHE_TTL_MS): Promise<T> {
  const now = Date.now();
  const hit = _readCache.get(url);
  if (hit && hit.expiresAt > now) return hit.promise as Promise<T>;

  const promise = fetchJson<T>(url).catch((error) => {
    const current = _readCache.get(url);
    if (current?.promise === promise) _readCache.delete(url);
    throw error;
  });
  setCachedJson(url, { expiresAt: now + ttlMs, promise });
  return promise;
}

async function postJson<T>(url: string, body: unknown): Promise<T> {
  const res = await rasedFetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    throw new Error(await apiErrorMessage(res, "API"));
  }
  return res.json();
}

function formatApiDetail(detail: unknown): string | null {
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail)) return detail.map((item) => formatApiDetail(item) ?? JSON.stringify(item)).join("; ");
  if (detail && typeof detail === "object") {
    const record = detail as Record<string, unknown>;
    if (typeof record.msg === "string") return record.msg;
    if (typeof record.message === "string") return record.message;
    return JSON.stringify(detail);
  }
  return null;
}

async function apiErrorMessage(res: Response, label: string): Promise<string> {
  const body = await res.text().catch(() => res.statusText);
  if (body) {
    try {
      const parsed = JSON.parse(body) as { detail?: unknown };
      const detail = formatApiDetail(parsed.detail);
      if (detail) return `${label} (${res.status}): ${detail}`;
    } catch {
      // Fall through to raw body.
    }
  }
  return `${label} (${res.status}): ${body || res.statusText}`;
}

export async function checkHealth(): Promise<HealthStatus> {
  return fetchJson<HealthStatus>(`${API_BASE}/api/health`);
}

/**
 * Public freshness endpoint — intentionally fetched WITHOUT auth headers so a
 * stale/invalid token can never bounce the whole app to /login just because
 * the freshness strip polled in the background.
 */
export async function fetchDataStatus(): Promise<DataStatusResponse> {
  const res = await fetch(`${API_BASE}/api/data-status`, { cache: "no-store" });
  if (!res.ok) throw new Error(`data-status (${res.status})`);
  return res.json();
}

export async function uploadExcel(file: File): Promise<UploadResult | IngestReceipt> {
  const form = new FormData();
  form.append("file", file);
  const res = await rasedFetch(`${API_BASE}/api/upload`, {
    method: "POST",
    body: form,
  });
  if (!res.ok) {
    throw new Error(await apiErrorMessage(res, "Upload failed"));
  }
  return res.json();
}

/** Upload any of the six producer files; the backend detects the channel. */
export async function uploadAny(file: File): Promise<IngestReceipt> {
  const form = new FormData();
  form.append("file", file);
  const res = await rasedFetch(`${API_BASE}/api/upload/auto`, {
    method: "POST",
    body: form,
  });
  if (!res.ok) {
    throw new Error(await apiErrorMessage(res, "Upload failed"));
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
  return fetchJsonCached<ForecastPoint[]>(`${API_BASE}/api/forecast${qs ? `?${qs}` : ""}`);
}

export async function fetchQmoResourceBoard(params: {
  port_cd: number;
  date?: string;
}): Promise<QmoResourceBoardResponse> {
  const sp = new URLSearchParams({ port_cd: String(params.port_cd) });
  if (params.date) sp.set("date", params.date);
  return fetchJsonCached<QmoResourceBoardResponse>(
    `${API_BASE}/api/qmo/resource-board?${sp.toString()}`,
    QMO_READ_CACHE_TTL_MS,
  );
}

export async function fetchQmoResourceTable(params: {
  port_cd: number;
  date?: string;
}): Promise<QmoResourceTableResponse> {
  const sp = new URLSearchParams({ port_cd: String(params.port_cd) });
  if (params.date) sp.set("date", params.date);
  return fetchJsonCached<QmoResourceTableResponse>(
    `${API_BASE}/api/qmo/resource-table?${sp.toString()}`,
    QMO_READ_CACHE_TTL_MS,
  );
}

export async function fetchQmoManualResources(params: {
  port_cd: number;
  date: string;
}): Promise<QmoManualResourcesListResponse> {
  const sp = new URLSearchParams({ port_cd: String(params.port_cd), date: params.date });
  return fetchJson<QmoManualResourcesListResponse>(
    `${API_BASE}/api/qmo/manual-resources?${sp.toString()}`,
  );
}

export async function saveQmoManualResources(
  payload: QmoManualResourcesRequest,
): Promise<QmoManualResourcesResponse> {
  const response = await postJson<QmoManualResourcesResponse>(
    `${API_BASE}/api/qmo/manual-resources`,
    payload,
  );
  clearQmoResourceCache();
  return response;
}

export async function askQmoAssistant(params: {
  selected_port_code: number;
  date: string;
  message: string;
  language?: "ar" | "en";
  history?: Array<{ role: "assistant" | "user"; content: string }>;
}): Promise<QmoAssistantResponse> {
  return postJson<QmoAssistantResponse>(`${API_BASE}/api/qmo/assistant`, params);
}

function activityParams(params: ActivityMonitoringParams = {}): URLSearchParams {
  const sp = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === "") continue;
    sp.set(key, String(value));
  }
  return sp;
}

export async function trackActivity(payload: ActivityTrackPayload): Promise<ActivityEventResponse> {
  return postJson<ActivityEventResponse>(`${API_BASE}/api/activity/events`, payload);
}

export async function fetchActivityMonitoring(
  params: ActivityMonitoringParams = {},
): Promise<ActivityMonitoringResponse> {
  const sp = activityParams(params);
  const qs = sp.toString();
  return fetchJson<ActivityMonitoringResponse>(
    `${API_BASE}/api/activity/monitoring${qs ? `?${qs}` : ""}`,
  );
}

export async function fetchActivityEvents(
  params: ActivityMonitoringParams & { cursor?: string; limit?: number } = {},
): Promise<ActivityListResponse> {
  const sp = activityParams(params);
  const qs = sp.toString();
  return fetchJson<ActivityListResponse>(
    `${API_BASE}/api/activity/events${qs ? `?${qs}` : ""}`,
  );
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

export async function uploadActuals(file: File): Promise<ActualsUploadResult | IngestReceipt> {
  const form = new FormData();
  form.append("file", file);
  const res = await rasedFetch(`${API_BASE}/api/upload/actuals`, {
    method: "POST",
    body: form,
  });
  if (!res.ok) {
    throw new Error(await apiErrorMessage(res, "Actuals upload failed"));
  }
  return res.json();
}

export async function uploadAligned(file: File): Promise<AlignedUploadResult | IngestReceipt> {
  const form = new FormData();
  form.append("file", file);
  const res = await rasedFetch(`${API_BASE}/api/upload/aligned`, {
    method: "POST",
    body: form,
  });
  if (!res.ok) {
    throw new Error(await apiErrorMessage(res, "Aligned upload failed"));
  }
  return res.json();
}

export async function uploadEvents(file: File): Promise<EventsUploadResult | IngestReceipt> {
  const form = new FormData();
  form.append("file", file);
  const res = await rasedFetch(`${API_BASE}/api/upload/events`, {
    method: "POST",
    body: form,
  });
  if (!res.ok) {
    throw new Error(await apiErrorMessage(res, "Events upload failed"));
  }
  return res.json();
}

export async function uploadQmoLanes(file: File): Promise<QmoLanesUploadResult> {
  const form = new FormData();
  form.append("file", file);
  const res = await rasedFetch(`${API_BASE}/api/upload/qmo-lanes`, {
    method: "POST",
    body: form,
  });
  if (!res.ok) throw new Error(await apiErrorMessage(res, "QMO upload failed"));
  const result = (await res.json()) as QmoLanesUploadResult;
  clearQmoResourceCache();
  return result;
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
  return fetchJsonCached<EventInfo[]>(`${API_BASE}/api/events?${sp.toString()}`);
}

export async function downloadEventsReport(
  params: {
    port_cd: number;
    date?: string;
    date_from?: string;
    date_to?: string;
  },
  format: "pdf" | "xlsx",
  lang: "ar" | "en",
): Promise<void> {
  const sp = new URLSearchParams({
    port_cd: String(params.port_cd),
    format,
    lang,
  });
  if (params.date) sp.set("date", params.date);
  if (params.date_from) sp.set("date_from", params.date_from);
  if (params.date_to) sp.set("date_to", params.date_to);

  const res = await rasedFetch(`${API_BASE}/api/events/export?${sp.toString()}`, {
    cache: "no-store",
  });
  if (!res.ok) {
    throw new Error(await apiErrorMessage(res, "Events export"));
  }

  const blob = await res.blob();
  const disposition = res.headers.get("Content-Disposition") ?? "";
  const filenameMatch = disposition.match(/filename="?([^";]+)"?/i);
  const fallbackRange = params.date ?? `${params.date_from ?? "start"}-${params.date_to ?? "end"}`;
  const filename = filenameMatch?.[1] ?? `rased-events-${params.port_cd}-${fallbackRange}.${format}`;
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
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
  const res = await rasedFetch(`${API_BASE}/api/qmo/scenarios`, { method: "POST" });
  if (!res.ok) throw new Error(await apiErrorMessage(res, "QMO scenario create"));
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
  const res = await rasedFetch(`${API_BASE}/api/qmo/scenarios/${scenarioId}/port-config/${configId}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(await apiErrorMessage(res, "QMO config save"));
  return res.json();
}

export async function updateQmoEmployee(
  scenarioId: number,
  employeeId: number,
  payload: Partial<{ shift_1: number; shift_2: number; shift_3: number }>,
): Promise<unknown> {
  const res = await rasedFetch(`${API_BASE}/api/qmo/scenarios/${scenarioId}/employees/${employeeId}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(await apiErrorMessage(res, "QMO employee save"));
  return res.json();
}

export async function fetchQmoPortEmployeeRoles(portName: string): Promise<string[]> {
  const sp = new URLSearchParams({ port_name: portName });
  return fetchJson<string[]>(`${API_BASE}/api/qmo/port-employee-roles?${sp.toString()}`);
}

export async function updateBaselineEmployee(employeeId: number, payload: {
  shift_1: number; shift_2: number; shift_3: number; total_employees: number; productivity_per_hour: number;
}): Promise<unknown> {
  const response = await rasedFetch(`${API_BASE}/api/qmo/baseline-employees/${employeeId}`, {
    method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload),
  });
  if (!response.ok) throw new Error(await apiErrorMessage(response, "Employee save"));
  return response.json();
}

export async function createRosterOnlyEmployee(payload: {
  port_name: string; lane_type: "Passenger" | "Cargo"; job_family: string;
  shift_1: number; shift_2: number; shift_3: number;
  total_employees: number; productivity_per_hour: number;
}): Promise<QmoRosterRuleRow> {
  const response = await rasedFetch(`${API_BASE}/api/qmo/roster-rules`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...payload, roster_only: true }),
  });
  if (!response.ok) throw new Error(await apiErrorMessage(response, "Roster role create"));
  return response.json();
}

export interface RosterCsvPreview {
  portName: string; workDays: number; restDays: number; saved: boolean;
  rows: { port_name: string; lane_type: string; job_family: string; shift_1_min: number; shift_2_min: number; shift_3_min: number; total_employees: number; productivity_per_hour: number }[];
}

export async function uploadRosterCsv(portName: string, file: File, preview = true): Promise<RosterCsvPreview> {
  const body = new FormData();
  body.append("file", file);
  const query = new URLSearchParams({ port_name: portName, preview: String(preview) });
  const response = await rasedFetch(`${API_BASE}/api/qmo/roster/import?${query}`, { method: "POST", body });
  if (!response.ok) throw new Error(await apiErrorMessage(response, "Roster CSV"));
  return response.json();
}

export async function fetchQmoRosterRules(
  params?: { port_name?: string },
): Promise<QmoRosterRuleRow[]> {
  const sp = new URLSearchParams();
  if (params?.port_name) sp.set("port_name", params.port_name);
  const qs = sp.toString();
  return fetchJson<QmoRosterRuleRow[]>(
    `${API_BASE}/api/qmo/roster-rules${qs ? `?${qs}` : ""}`,
  );
}

export async function createQmoRosterRule(
  payload: {
    port_name: string;
    lane_type: string;
    job_family: string;
    shift_1_min?: number;
    shift_2_min?: number;
    shift_3_min?: number;
    total_employees?: number;
    on_leave_min?: number | null;
    on_leave_max?: number | null;
    without_leave_count?: number | null;
    surplus_count?: number;
    productivity_per_hour?: number | null;
    notes?: string | null;
  },
): Promise<QmoRosterRuleRow> {
  const res = await rasedFetch(`${API_BASE}/api/qmo/roster-rules`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(await apiErrorMessage(res, "QMO roster rule create"));
  return res.json();
}

export async function updateQmoRosterRule(
  ruleId: number,
  payload: Partial<{
    shift_1_min: number;
    shift_2_min: number;
    shift_3_min: number;
    total_employees: number;
    on_leave_min: number | null;
    on_leave_max: number | null;
    without_leave_count: number | null;
    surplus_count: number;
    productivity_per_hour: number | null;
    rotation_pattern: string;
    notes: string | null;
  }>,
): Promise<unknown> {
  const res = await rasedFetch(`${API_BASE}/api/qmo/roster-rules/${ruleId}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(await apiErrorMessage(res, "QMO roster rule save"));
  return res.json();
}

export async function deleteQmoRosterRule(ruleId: number): Promise<unknown> {
  const res = await rasedFetch(`${API_BASE}/api/qmo/roster-rules/${ruleId}`, {
    method: "DELETE",
  });
  if (!res.ok) throw new Error(await apiErrorMessage(res, "QMO roster rule delete"));
  return res.json();
}

export async function fetchQmoRosterSurplusSuggestion(
  ruleId: number,
): Promise<QmoRosterSurplusSuggestion> {
  return fetchJson<QmoRosterSurplusSuggestion>(
    `${API_BASE}/api/qmo/roster-rules/${ruleId}/surplus-suggestion`,
  );
}

export async function fetchQmoRosterPortSettings(
  portName: string,
): Promise<QmoRosterPortSettings> {
  const sp = new URLSearchParams({ port_name: portName });
  return fetchJson<QmoRosterPortSettings>(
    `${API_BASE}/api/qmo/roster-port-settings?${sp.toString()}`,
  );
}

export async function updateQmoRosterPortSettings(
  portName: string,
  payload: Partial<{ work_days: number; rest_days: number; rotation_pattern: string; cycle_start_date: string }>,
): Promise<QmoRosterPortSettings> {
  const sp = new URLSearchParams({ port_name: portName });
  const res = await rasedFetch(
    `${API_BASE}/api/qmo/roster-port-settings?${sp.toString()}`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    },
  );
  if (!res.ok) throw new Error(await apiErrorMessage(res, "QMO roster port settings save"));
  return res.json();
}

export async function generateQmoRoster(
  params: { port_name: string; month: string; version?: "legacy" | "overlap_v2" },
  overrides?: Record<number, { shift_1_min: number; shift_2_min: number; shift_3_min: number }>,
): Promise<QmoRosterGenerateResponse> {
  const sp = new URLSearchParams({ port_name: params.port_name, month: params.month, version: params.version ?? "legacy" });
  const res = await rasedFetch(
    `${API_BASE}/api/qmo/roster/generate?${sp.toString()}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(overrides ?? {}),
    },
  );
  if (!res.ok) throw new Error(await apiErrorMessage(res, "QMO roster generate"));
  return res.json();
}

export async function fetchQmoRosterGrid(
  params: { port_name: string; month: string },
): Promise<QmoRosterGridResponse> {
  const sp = new URLSearchParams({ port_name: params.port_name, month: params.month });
  return fetchJson<QmoRosterGridResponse>(
    `${API_BASE}/api/qmo/roster?${sp.toString()}`,
  );
}

export async function downloadQmoRosterReport(
  params: { port_name: string; month: string },
  lang: "ar" | "en",
): Promise<void> {
  const sp = new URLSearchParams({ port_name: params.port_name, month: params.month, lang });
  const res = await rasedFetch(`${API_BASE}/api/qmo/roster/export?${sp.toString()}`, {
    cache: "no-store",
  });
  if (!res.ok) {
    throw new Error(await apiErrorMessage(res, "QMO roster export"));
  }

  const blob = await res.blob();
  const disposition = res.headers.get("Content-Disposition") ?? "";
  const filenameMatch = disposition.match(/filename="?([^";]+)"?/i);
  const filename = filenameMatch?.[1] ?? `rased-roster-${params.port_name}-${params.month}.xlsx`;
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

export async function calculateQmoScenario(
    scenarioId: number,
    params?: { port_cd?: number; port_name?: string; date?: string },
): Promise<QmoRunResult> {
  const sp = new URLSearchParams();
  if (params?.port_cd != null) sp.set("port_cd", String(params.port_cd));
    if (params?.port_name) sp.set("port_name", params.port_name);
    if (params?.date) sp.set("date", params.date);
  const qs = sp.toString();
  const res = await rasedFetch(`${API_BASE}/api/qmo/scenarios/${scenarioId}/calculate${qs ? `?${qs}` : ""}`, {
    method: "POST",
  });
  if (!res.ok) throw new Error(await apiErrorMessage(res, "QMO calculation"));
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

export async function fetchQmoDailyMetrics(
    scenarioId: number,
    portName: string,
    params?: { date?: string },
): Promise<QmoDailyMetricResult[]> {
    const sp = new URLSearchParams();
    if (params?.date) sp.set("date", params.date);
    const qs = sp.toString();
    return fetchJson<QmoDailyMetricResult[]>(
      `${API_BASE}/api/qmo/scenarios/${scenarioId}/results/${encodeURIComponent(portName)}/daily${qs ? `?${qs}` : ""}`,
    );
}

export async function fetchQmoForecastDates(
    scenarioId: number,
    portName: string,
): Promise<string[]> {
    return fetchJson<string[]>(
      `${API_BASE}/api/qmo/scenarios/${scenarioId}/forecast-dates/${encodeURIComponent(portName)}`,
    );
}

export async function fetchQmoShifts(
  scenarioId: number,
  portName: string,
  params?: { date?: string },
): Promise<QmoShiftResult[]> {
  const sp = new URLSearchParams();
  if (params?.date) sp.set("date", params.date);
  const qs = sp.toString();
  return fetchJson<QmoShiftResult[]>(
    `${API_BASE}/api/qmo/scenarios/${scenarioId}/results/${encodeURIComponent(portName)}/shifts${qs ? `?${qs}` : ""}`,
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

export interface ResourceUploadResult {
  baseline_id: number;
  port_config_rows: number | null;
  employee_rows: number | null;
  cleared_results: number;
  ports: string[];
}

export async function uploadQmoResources(port: File | null, employee: File | null): Promise<ResourceUploadResult> {
  const form = new FormData();
  if (port) form.append("real_port", port);
  if (employee) form.append("real_employee", employee);
  const res = await rasedFetch(`${API_BASE}/api/upload/qmo-resources`, { method: "POST", body: form });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error(body?.detail || `Resource upload failed (${res.status})`);
  }
  return res.json();
}
