"""
Pydantic schemas for the Rased traffic API.
Aligned with the Excel structure the forecasting team provides.
"""
from __future__ import annotations

from typing import Any

from pydantic import BaseModel, Field


class PortMeta(BaseModel):
    port_cd: int
    port_name: str
    latitude: float
    longitude: float
    arrival: str
    departure: str
    segment: str


class DailyTraffic(BaseModel):
    port_cd: int
    date: str  # YYYY-MM-DD
    volume: float
    steady_volume: float | None = None
    return_volume: float | None = None
    return_lag1: float | None = None
    return_lag2: float | None = None
    return_lag3: float | None = None
    return_lag4: float | None = None
    return_lag5: float | None = None
    return_lag6: float | None = None
    return_lag7: float | None = None
    # Weather
    tavg: float | None = None
    tmin: float | None = None
    tmax: float | None = None
    wspd: float | None = None
    prcp: float | None = None
    # Calendar flags
    ramadan: int = 0
    eid_ul_fitr: int = 0
    eid_ul_adha: int = 0
    ksa_holiday: int = 0
    salary_week: int = 0
    segment: str = "ركاب"


class PortSummary(BaseModel):
    port_cd: int
    port_name: str
    latitude: float
    longitude: float
    segment: str
    arrival: str
    departure: str
    total_volume: float
    avg_daily_volume: float
    max_daily_volume: float
    normal_daily_volume: float | None = None
    capacity_daily_volume: float | None = None
    capacity_utilization_pct: float | None = None
    capacity_baseline_type: str | None = None
    days_count: int
    date_min: str
    date_max: str
    # Forecast-schema breakdowns (populated when data has GROUP column).
    # passenger = sum of groups 1+2; cargo = sum of groups 3+4.
    passenger_avg_daily: float | None = None
    cargo_avg_daily: float | None = None
    today_predicted_passenger: float | None = None
    today_predicted_cargo: float | None = None
    today_actual_passenger: float | None = None
    today_actual_cargo: float | None = None
    today_date: str | None = None  # date used for "today_*" fields (YYYY-MM-DD)


class HeatmapPoint(BaseModel):
    latitude: float
    longitude: float
    intensity: float


class UploadResult(BaseModel):
    status: str
    rows_parsed: int
    ports_found: int
    date_range: str
    segments: list[str]
    has_forecast: bool = False


class IngestReceipt(BaseModel):
    """Receipt for a producer file stored through the shared ingestion channel."""
    status: str
    dataset: str
    rows: int
    note: str | None = None


class ForecastPoint(BaseModel):
    """Per-day forecast + actual, grouped by direction & segment.

    `predicted_lower` / `predicted_upper` are the model's confidence-interval
    bounds (CFE_LOWER / CFE_UPPER) when available, used to render a shaded
    uncertainty band around the predicted line on the chart.
    """
    port_cd: int
    date: str
    group: int           # 1/2/3/4
    direction: str       # "in" | "out"
    segment: str         # "passengers" | "cargo"
    predicted: float | None = None
    predicted_lower: float | None = None
    predicted_upper: float | None = None
    actual: float | None = None


class HourlyForecastPoint(BaseModel):
    """Hourly prediction for a single (port, group, date).

    Per product spec: hourly actuals are NOT tracked; only hourly predictions
    are returned (derived from daily FF × RATIO upstream).
    """
    port_cd: int
    group: int
    date: str
    hour: int  # 0..23
    predicted: float | None = None
    # Peak-hour info, from the shared definition also used by QMO and the
    # shift roster (app.services.peak_hours) -- computed from this same
    # day's 24 hourly values, not a separate/looser threshold.
    peak_factor: float | None = None
    is_peak_hour: bool | None = None
    sustained_peak: bool | None = None


class ActualsUploadResult(BaseModel):
    status: str
    rows_parsed: int
    values_present: int  # how many rows have non-null ACTUAL
    ports_found: int
    date_range: str


class AlignedUploadResult(BaseModel):
    status: str
    rows_parsed: int
    ports_found: int
    groups_found: list[int]
    date_range: str
    has_ci: bool


class EventInfo(BaseModel):
    """A regional event/holiday relevant to a port (drives 'why is there
    congestion?' explanations)."""
    date: str
    country: str
    name: str
    type: str | None = None       # Major / Event / Minor
    behavior: str | None = None   # Recurring / One-time / Seasonal
    category: str | None = None   # Religious / Sports / Cultural ...
    country_ar: str | None = None
    name_ar: str | None = None
    type_ar: str | None = None
    behavior_ar: str | None = None
    category_ar: str | None = None


class EventsUploadResult(BaseModel):
    status: str
    rows_parsed: int
    countries_found: list[str]
    date_range: str


class QmoLanesUploadResult(BaseModel):
    status: str
    rows_parsed: int
    ports_found: int
    date_range: str
    source_file: str = "out_lanes.csv"


class QmoShiftSummary(BaseModel):
    shiftId: str
    shiftName: str
    shiftNameEn: str
    startTime: str | None = None
    endTime: str | None = None
    totalEmployees: int | None = None
    activeLanes: int | None = None
    checkpointAllocation: int | None = None
    xrayAllocation: int | None = None
    utilizationPercent: float | None = None
    operationalLoad: float | None = None
    statusColor: str = "green"


class QmoStagePipelineItem(BaseModel):
    stageName: str
    bottleneckType: str | None = None
    currentLanes: int | None = None
    neededLanes: int | None = None
    extraLanes: int | None = None
    currentEmployees: int | None = None
    neededEmployees: int | None = None
    extraEmployees: int | None = None
    utilizationPct: float | None = None
    waitP90Min: float | None = None
    pctWithWait: float | None = None


class QmoRecommendation(BaseModel):
    title: str
    action: str | None = None
    priority: str | None = None
    riskLevel: str = "low"
    stage: str | None = None
    laneType: str | None = None
    direction: str | None = None
    shift: str | None = None
    reason: str | None = None
    impact: str | None = None
    extraLanes: int | None = None
    extraEmployees: int | None = None


class QmoResourceBoardResponse(BaseModel):
    portName: str
    sourceFreshness: dict[str, str | None]
    hasQmoData: bool
    readinessScore: float | None = None
    riskLevel: str = "unknown"
    peakHour: int | None = None
    peakLaneType: str | None = None
    peakDirection: str | None = None
    bottleneckStage: str | None = None
    bottleneckType: str | None = None
    currentLanes: int | None = None
    neededLanes: int | None = None
    extraLanes: int | None = None
    currentEmployees: int | None = None
    neededEmployees: int | None = None
    extraEmployees: int | None = None
    utilizationPct: float | None = None
    waitP90Min: float | None = None
    pctWithWait: float | None = None
    shiftSummary: list[QmoShiftSummary] = Field(default_factory=list)
    stagePipeline: list[QmoStagePipelineItem] = Field(default_factory=list)
    topRecommendations: list[QmoRecommendation] = Field(default_factory=list)


class QmoResourceShiftCell(BaseModel):
    shiftId: str
    shiftName: str
    shiftNameEn: str
    timeRange: str
    hour: int | None = None
    currentLanes: int | None = None
    recommendedLanes: int | None = None
    extraLanes: int | None = None
    currentEmployees: int | None = None
    recommendedEmployees: int | None = None
    extraEmployees: int | None = None
    utilizationPct: float | None = None
    status: str | None = None


class QmoResourceTableRow(BaseModel):
    rowId: str | None = None
    hour: int | None = None
    direction: str
    directionAr: str
    procedure: str
    procedureAr: str
    laneType: str | None = None
    shifts: list[QmoResourceShiftCell] = Field(default_factory=list)


class QmoResourceTableResponse(BaseModel):
    portName: str
    sourceFreshness: dict[str, str | None]
    hasQmoData: bool
    date: str
    rows: list[QmoResourceTableRow] = Field(default_factory=list)


class QmoManualResourceValues(BaseModel):
    passports: int = Field(..., ge=0, le=500)
    vehicles: int = Field(..., ge=0, le=500)
    inspection: int = Field(..., ge=0, le=500)
    cargo: int = Field(..., ge=0, le=500)


class QmoManualResourceRowInput(BaseModel):
    rowId: str = Field(..., min_length=1, max_length=80)
    shiftId: str = Field(..., min_length=1, max_length=20)
    recommendedEmployees: int = Field(..., ge=0, le=500)
    recommendedLanes: int | None = Field(default=None, ge=0, le=500)


class QmoManualResourceRowOverride(BaseModel):
    rowId: str
    shiftId: str
    recommendedEmployees: int
    recommendedLanes: int | None = None


class QmoManualResourcesRequest(BaseModel):
    port_cd: int = Field(..., ge=1)
    date: str = Field(..., pattern=r"^\d{4}-\d{2}-\d{2}$")
    shift_id: str | None = Field(default=None, min_length=1, max_length=20)
    resources: QmoManualResourceValues | None = None
    rows: list[QmoManualResourceRowInput] = Field(default_factory=list, max_length=120)
    notes: str | None = Field(default=None, max_length=500)


class QmoManualResourceOverride(BaseModel):
    port_cd: int
    date: str
    shift_id: str
    resources: QmoManualResourceValues | None = None
    rows: list[QmoManualResourceRowOverride] = Field(default_factory=list)
    notes: str | None = None
    updated_at: str


class QmoManualResourcesResponse(BaseModel):
    success: bool
    message: str
    override: QmoManualResourceOverride
    resourceTable: QmoResourceTableResponse | None = None


class QmoManualResourcesListResponse(BaseModel):
    port_cd: int
    date: str
    overrides: list[QmoManualResourceOverride] = Field(default_factory=list)


class QmoAssistantHistoryMessage(BaseModel):
    role: str = Field(..., pattern=r"^(assistant|user)$")
    content: str = Field(..., min_length=1, max_length=1200)


class QmoAssistantRequest(BaseModel):
    selected_port_code: int = Field(..., ge=1)
    date: str = Field(..., pattern=r"^\d{4}-\d{2}-\d{2}$")
    message: str = Field(..., min_length=1, max_length=1000)
    language: str | None = Field(default=None, pattern=r"^(ar|en)$")
    history: list[QmoAssistantHistoryMessage] = Field(default_factory=list, max_length=10)


class QmoAssistantEvidenceRow(BaseModel):
    portName: str
    portCode: int
    date: str
    direction: str | None = None
    procedure: str | None = None
    laneType: str | None = None
    shift: str | None = None
    currentLanes: int | None = None
    recommendedLanes: int | None = None
    extraLanesNeeded: int | None = None
    currentEmployees: int | None = None
    recommendedEmployees: int | None = None
    extraEmployeesNeeded: int | None = None
    status: str | None = None
    attentionFlag: str | None = None


class QmoAssistantResponse(BaseModel):
    assistantName: str = "مُعين"
    subtitle: str = "مساعد راصد الذكي لتوزيع الموارد"
    language: str = "ar"
    portName: str | None = None
    portCode: int | None = None
    date: str | None = None
    answer: str
    recommendation: str | None = None
    usedNumbers: bool = False
    evidence: list[QmoAssistantEvidenceRow] = Field(default_factory=list)
    refused: bool = False
    unavailable: bool = False
    source: str = "qmo_resource_tools"


class ActivityTrackRequest(BaseModel):
    event_type: str = Field(..., min_length=1, max_length=80)
    page_path: str | None = Field(default="", max_length=240)
    module: str | None = Field(default="", max_length=80)
    status: str | None = Field(default="", max_length=40)
    port_cd: int | None = Field(default=None, ge=1)
    session_id: str | None = Field(default="", max_length=120)
    duration_ms: int | None = Field(default=None, ge=0)
    metadata: dict[str, Any] = Field(default_factory=dict)


class ActivityEventUser(BaseModel):
    id: str
    email: str
    username: str = ""
    name: str = ""
    role: str
    port_cd: int | None = None
    country: str = ""


class ActivityEventResponse(BaseModel):
    id: str
    occurred_at: str
    user: ActivityEventUser
    event_type: str
    event_label: str
    status: str = ""
    page_path: str = ""
    module: str = ""
    session_id: str = ""
    duration_ms: int | None = None
    metadata: dict[str, Any] = Field(default_factory=dict)


class ActivityListResponse(BaseModel):
    items: list[ActivityEventResponse] = Field(default_factory=list)
    next_cursor: str | None = None


class ActivityKpis(BaseModel):
    users_online: int = 0
    active_sessions: int = 0
    idle_users: int = 0
    offline_users: int = 0
    ports_currently_active: int = 0
    total_events_today: int = 0


class ActivityUserSummary(BaseModel):
    user_id: str
    email: str
    username: str = ""
    name: str = ""
    role: str
    port_cd: int | None = None
    country: str = ""
    status: str
    last_activity: str | None = None
    minutes_since_last_activity: int | None = None
    session_duration_minutes: int = 0
    pages_visited: int = 0
    events_today: int = 0
    interaction_score: int = 0


class ActivityPortSummary(BaseModel):
    port_cd: int
    last_activity: str | None = None
    minutes_since_last_activity: int | None = None
    events_today: int = 0
    online_users: int = 0
    users_count: int = 0
    health: str = "quiet"


class ActivityEventTypeSummary(BaseModel):
    event_type: str
    event_label: str
    count: int = 0


class ActivityHeatmapCell(BaseModel):
    weekday: str | int
    hour: str | int
    count: int = 0


class ActivityInsight(BaseModel):
    severity: str = "neutral"
    title: str
    body: str


class ActivityMonitoringResponse(BaseModel):
    generated_at: str
    config: dict[str, int]
    kpis: ActivityKpis
    users: list[ActivityUserSummary] = Field(default_factory=list)
    ports: list[ActivityPortSummary] = Field(default_factory=list)
    event_types: list[ActivityEventTypeSummary] = Field(default_factory=list)
    heatmap: list[ActivityHeatmapCell] = Field(default_factory=list)
    recent_events: list[ActivityEventResponse] = Field(default_factory=list)
    next_cursor: str | None = None
    insights: list[ActivityInsight] = Field(default_factory=list)


class LoginRequest(BaseModel):
    email: str
    password: str


class AuthUserResponse(BaseModel):
    id: str
    email: str
    name: str
    role: str
    username: str = ""
    port_cd: int | None = None
    allowed_port_cds: list[int] | None = None
    scope: str = "all"
    country: str = ""
    employee_id: str = ""
    last_login_ip: str = ""
    last_login_at: str | None = None


class LoginResponse(BaseModel):
    token: str
    user: AuthUserResponse
