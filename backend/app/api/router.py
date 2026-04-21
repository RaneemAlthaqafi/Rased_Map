"""
Rased API router — all endpoints.
"""
from __future__ import annotations

import shutil

from fastapi import APIRouter, File, Query, UploadFile

from ..config import EXCEL_PATH
from ..models.schemas import (
    DailyTraffic,
    ForecastPoint,
    HeatmapPoint,
    PortMeta,
    PortSummary,
    UploadResult,
)
from ..services import data_store

router = APIRouter(prefix="/api", tags=["rased"])


# ─── Health ────────────────────────────────────────────────────────────────────

@router.get("/health")
def health():
    return {
        "status": "ok",
        "data_loaded": data_store.is_loaded(),
        "rows": data_store.get_row_count(),
        "has_forecast": data_store.has_forecast_schema(),
    }


# ─── Upload ────────────────────────────────────────────────────────────────────

@router.post("/upload", response_model=UploadResult)
async def upload_excel(file: UploadFile = File(...)):
    """Upload a forecasting file (.xlsx or .csv). Overwrites any previously uploaded data."""
    # Determine extension from the uploaded filename.
    fname = (file.filename or "data.xlsx").lower()
    if fname.endswith(".csv"):
        save_path = EXCEL_PATH.with_suffix(".csv")
    else:
        save_path = EXCEL_PATH.with_suffix(".xlsx")

    # Save to disk.
    with open(save_path, "wb") as f:
        shutil.copyfileobj(file.file, f)

    # Parse and load into memory.
    rows = data_store.load_from_disk(save_path)
    ports = data_store.get_ports()
    dr = data_store.get_date_range()
    segments = list({p.segment for p in ports})

    return UploadResult(
        status="ok",
        rows_parsed=rows,
        ports_found=len(ports),
        date_range=f"{dr[0]} → {dr[1]}" if dr else "—",
        segments=segments,
        has_forecast=data_store.has_forecast_schema(),
    )


# ─── Ports ─────────────────────────────────────────────────────────────────────

@router.get("/ports", response_model=list[PortMeta])
def list_ports():
    """List all ports present in the uploaded data."""
    return data_store.get_ports()


@router.get("/ports/summary", response_model=list[PortSummary])
def port_summaries():
    """Aggregated summary per port (total volume, avg, max, date range)."""
    return data_store.get_port_summary()


# ─── Daily traffic ─────────────────────────────────────────────────────────────

@router.get("/traffic/daily", response_model=list[DailyTraffic])
def daily_traffic(
    port_cd: int | None = Query(None, description="Filter by port code"),
    date_from: str | None = Query(None, description="YYYY-MM-DD"),
    date_to: str | None = Query(None, description="YYYY-MM-DD"),
    segment: str | None = Query(None, description="e.g. ركاب or شحن"),
    limit: int = Query(500, ge=1, le=10000),
):
    """Daily VOLUME records, optionally filtered by port, date range, and segment."""
    return data_store.get_daily_traffic(
        port_cd=port_cd,
        date_from=date_from,
        date_to=date_to,
        segment=segment,
        limit=limit,
    )


# ─── Heatmap ───────────────────────────────────────────────────────────────────

@router.get("/heatmap", response_model=list[HeatmapPoint])
def heatmap():
    """Heatmap points derived from the latest 7 days of volume data."""
    return data_store.get_heatmap()


# ─── Forecast (new schema) ─────────────────────────────────────────────────────

@router.get("/forecast", response_model=list[ForecastPoint])
def forecast(
    port_cd: int | None = Query(None, description="Filter by port code"),
    group: int | None = Query(None, ge=1, le=4, description="1=passengers in, 2=passengers out, 3=cargo in, 4=cargo out"),
    date_from: str | None = Query(None, description="YYYY-MM-DD"),
    date_to: str | None = Query(None, description="YYYY-MM-DD"),
):
    """Actual + Predicted values per day, grouped by direction and segment.

    Returns an empty list when the uploaded file does not contain the
    forecast schema (no GROUP / PREDICTED columns).
    """
    return data_store.get_forecast_rows(
        port_cd=port_cd, group=group, date_from=date_from, date_to=date_to
    )
