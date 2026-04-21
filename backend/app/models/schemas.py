"""
Pydantic schemas for the Rased traffic API.
Aligned with the Excel structure the forecasting team provides.
"""
from __future__ import annotations

from pydantic import BaseModel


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
    days_count: int
    date_min: str
    date_max: str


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


class ForecastPoint(BaseModel):
    """Per-day forecast + actual, grouped by direction & segment.

    CFE_UPPER / CFE_LOWER / CFE_CONFIDENCE and the algorithm name are
    intentionally excluded from the API response — those are internal
    dev-only fields.
    """
    port_cd: int
    date: str
    group: int           # 1/2/3/4
    direction: str       # "in" | "out"
    segment: str         # "passengers" | "cargo"
    predicted: float | None = None
    actual: float | None = None
