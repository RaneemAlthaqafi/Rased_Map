/**
 * Wire types — mirror the FastAPI Pydantic models EXACTLY, including casing.
 *
 * The backend mixes conventions: traffic/forecast/ports use snake_case, QMO
 * uses camelCase. We do NOT normalize casing on the wire; UI view-models
 * (src/domain/transforms.ts) translate into camelCase domain shapes.
 */

// ── Health & freshness ───────────────────────────────────────────────────────

export interface HealthStatus {
  status: string;
  app?: string;
  git_sha?: string;
  image_tag?: string;
  build_date?: string;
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
  qmo_lanes_ports?: number;
  qmo_lanes_date_range?: string;
  qmo_lanes_source?: string;
}

export interface DataStatusChannel {
  loaded: boolean;
  rows: number;
  last_modified: string | null; // ISO 8601 UTC
  source: string | null;
  date_range?: string | null;
}

export interface DataStatus {
  status: string;
  data_version: string; // 16-hex fingerprint; changes when any channel changes
  server_time: string; // ISO 8601 UTC
  any_loaded: boolean;
  channels: {
    predictions: DataStatusChannel;
    actuals: DataStatusChannel;
    aligned: DataStatusChannel;
    events: DataStatusChannel;
    qmo_lanes: DataStatusChannel;
  };
}

// ── Auth ─────────────────────────────────────────────────────────────────────

export interface LoginRequest {
  email: string;
  password: string;
}

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: string; // "admin" | "viewer"
  last_login_ip?: string;
  last_login_at?: string | null;
}

export interface LoginResponse {
  token: string;
  user: AuthUser;
}

// ── Ports & traffic ──────────────────────────────────────────────────────────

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
  capacity_baseline_type?: string | null;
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
  date: string; // YYYY-MM-DD
  volume: number;
  steady_volume: number | null;
  return_volume: number | null;
  tavg: number | null;
  tmin: number | null;
  tmax: number | null;
  wspd: number | null;
  prcp?: number | null;
  ramadan: number;
  eid_ul_fitr: number;
  eid_ul_adha: number;
  ksa_holiday: number;
  salary_week?: number;
  segment: string;
}

export interface HeatmapPoint {
  latitude: number;
  longitude: number;
  intensity: number; // 0..1
}

/** group: 1=pax in, 2=pax out, 3=cargo in, 4=cargo out. */
export type TrafficGroup = 1 | 2 | 3 | 4;

export interface ForecastPoint {
  port_cd: number;
  date: string; // YYYY-MM-DD
  group: number;
  direction: "in" | "out";
  segment: "passengers" | "cargo";
  predicted: number | null;
  predicted_lower?: number | null;
  predicted_upper?: number | null;
  actual: number | null;
}

export interface HourlyForecastPoint {
  port_cd: number;
  group: number;
  date: string;
  hour: number; // 0..23
  predicted: number | null;
}

export interface EventInfo {
  date: string; // YYYY-MM-DD
  country: string;
  name: string;
  type?: "Major" | "Event" | "Minor" | string | null;
  behavior?: "Recurring" | "One-time" | "Seasonal" | string | null;
  category?: "Religious" | "Sports" | "Cultural" | string | null;
}

// ── QMO (camelCase on the wire) — typed now, used in Phase 2 ──────────────────

export interface QmoResourceBoardResponse {
  portName: string;
  sourceFreshness: Record<string, string | null>;
  hasQmoData: boolean;
  readinessScore?: number | null;
  riskLevel: "high" | "medium" | "low" | "unknown" | string;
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
  shiftSummary: unknown[];
  stagePipeline: unknown[];
  topRecommendations: unknown[];
}

export interface ApiErrorBody {
  detail?: string;
}
