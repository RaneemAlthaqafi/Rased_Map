"""
In-memory data store backed by a parsed Excel DataFrame.
On startup, loads from disk if a previously uploaded file exists.
Thread-safe via a simple lock.
"""
from __future__ import annotations

import threading
from pathlib import Path

import pandas as pd

from ..models.schemas import (
    DailyTraffic,
    HeatmapPoint,
    PortMeta,
    PortSummary,
)
from .excel_parser import parse_excel

_lock = threading.Lock()
_df: pd.DataFrame | None = None


def load_from_disk(path: Path) -> int:
    """Parse the Excel at *path* and populate the in-memory store.

    Returns the number of rows loaded.
    """
    global _df
    df = parse_excel(path)
    with _lock:
        _df = df
    return len(df)


def is_loaded() -> bool:
    with _lock:
        return _df is not None and len(_df) > 0


def get_ports() -> list[PortMeta]:
    with _lock:
        if _df is None:
            return []
        cols = {"PORT_CD", "PORT_NAME", "LATITUDE", "LONGITUDE", "ARRIVAL", "DEPARTURE", "SEGMENT"}
        if not cols.issubset(_df.columns):
            return []
        ports = (
            _df[list(cols)]
            .drop_duplicates(subset=["PORT_CD", "SEGMENT"])
            .sort_values("PORT_CD")
        )
        return [
            PortMeta(
                port_cd=int(r["PORT_CD"]),
                port_name=str(r["PORT_NAME"]),
                latitude=float(r["LATITUDE"]),
                longitude=float(r["LONGITUDE"]),
                arrival=str(r.get("ARRIVAL", "")),
                departure=str(r.get("DEPARTURE", "")),
                segment=str(r.get("SEGMENT", "")),
            )
            for _, r in ports.iterrows()
        ]


def get_port_summary() -> list[PortSummary]:
    with _lock:
        if _df is None:
            return []
        df = _df.copy()

    if "VOLUME" not in df.columns:
        return []

    grouped = df.groupby(["PORT_CD", "PORT_NAME", "LATITUDE", "LONGITUDE", "SEGMENT", "ARRIVAL", "DEPARTURE"])
    out: list[PortSummary] = []
    for key, group in grouped:
        vol = group["VOLUME"].dropna()
        if vol.empty:
            continue
        out.append(PortSummary(
            port_cd=int(key[0]),
            port_name=str(key[1]),
            latitude=float(key[2]),
            longitude=float(key[3]),
            segment=str(key[4]),
            arrival=str(key[5]),
            departure=str(key[6]),
            total_volume=float(vol.sum()),
            avg_daily_volume=round(float(vol.mean()), 1),
            max_daily_volume=float(vol.max()),
            days_count=len(vol),
            date_min=str(group["DATE_STR"].min()),
            date_max=str(group["DATE_STR"].max()),
        ))
    return sorted(out, key=lambda p: -p.total_volume)


def get_daily_traffic(
    port_cd: int | None = None,
    date_from: str | None = None,
    date_to: str | None = None,
    segment: str | None = None,
    limit: int = 500,
) -> list[DailyTraffic]:
    with _lock:
        if _df is None:
            return []
        df = _df.copy()

    if port_cd is not None:
        df = df[df["PORT_CD"] == port_cd]
    if segment:
        df = df[df["SEGMENT"] == segment]
    if date_from:
        df = df[df["DATE_STR"] >= date_from]
    if date_to:
        df = df[df["DATE_STR"] <= date_to]

    df = df.sort_values("DATE").tail(limit)

    out: list[DailyTraffic] = []
    for _, r in df.iterrows():
        out.append(DailyTraffic(
            port_cd=int(r["PORT_CD"]),
            date=str(r["DATE_STR"]),
            volume=float(r["VOLUME"]) if pd.notna(r.get("VOLUME")) else 0,
            steady_volume=float(r["STEADY_VOLUME"]) if pd.notna(r.get("STEADY_VOLUME")) else None,
            return_volume=float(r["RETURN_VOLUME"]) if pd.notna(r.get("RETURN_VOLUME")) else None,
            return_lag1=float(r["RETURN_LAG1"]) if pd.notna(r.get("RETURN_LAG1")) else None,
            return_lag2=float(r["RETURN_LAG2"]) if pd.notna(r.get("RETURN_LAG2")) else None,
            return_lag3=float(r["RETURN_LAG3"]) if pd.notna(r.get("RETURN_LAG3")) else None,
            return_lag4=float(r["RETURN_LAG4"]) if pd.notna(r.get("RETURN_LAG4")) else None,
            return_lag5=float(r["RETURN_LAG5"]) if pd.notna(r.get("RETURN_LAG5")) else None,
            return_lag6=float(r["RETURN_LAG6"]) if pd.notna(r.get("RETURN_LAG6")) else None,
            return_lag7=float(r["RETURN_LAG7"]) if pd.notna(r.get("RETURN_LAG7")) else None,
            tavg=float(r["TAVG"]) if pd.notna(r.get("TAVG")) else None,
            tmin=float(r["TMIN"]) if pd.notna(r.get("TMIN")) else None,
            tmax=float(r["TMAX"]) if pd.notna(r.get("TMAX")) else None,
            wspd=float(r["WSPD"]) if pd.notna(r.get("WSPD")) else None,
            prcp=float(r["PRCP"]) if pd.notna(r.get("PRCP")) else None,
            ramadan=int(r.get("RAMADAN", 0)),
            eid_ul_fitr=int(r.get("EID_UL_FITR", 0)),
            eid_ul_adha=int(r.get("EID_UL_ADHA", 0)),
            ksa_holiday=int(r.get("KSA_HOLIDAY", 0)),
            salary_week=int(r.get("SALARY_WEEK", 0)),
            segment=str(r.get("SEGMENT", "")),
        ))
    return out


def get_heatmap() -> list[HeatmapPoint]:
    with _lock:
        if _df is None:
            return []
        df = _df.copy()

    if "VOLUME" not in df.columns:
        return []

    # Aggregate latest 7 days per port as a proxy for "current" heat.
    latest_date = df["DATE"].max()
    week_ago = latest_date - pd.Timedelta(days=7)
    recent = df[df["DATE"] >= week_ago]

    agg = recent.groupby(["PORT_CD", "LATITUDE", "LONGITUDE"]).agg(
        avg_vol=("VOLUME", "mean"),
    ).reset_index()

    max_vol = agg["avg_vol"].max() if len(agg) else 1
    if max_vol == 0:
        max_vol = 1

    return [
        HeatmapPoint(
            latitude=float(r["LATITUDE"]),
            longitude=float(r["LONGITUDE"]),
            intensity=round(float(r["avg_vol"]) / max_vol, 3),
        )
        for _, r in agg.iterrows()
    ]


def has_forecast_schema() -> bool:
    """True if the uploaded file contains the forecast schema (GROUP + PREDICTED)."""
    with _lock:
        if _df is None:
            return False
        return "GROUP" in _df.columns and ("PREDICTED" in _df.columns or "ACTUAL" in _df.columns)


def get_forecast_rows(
    port_cd: int | None = None,
    group: int | None = None,
    date_from: str | None = None,
    date_to: str | None = None,
) -> list[dict]:
    """Return forecast rows for the dashboard (Actual + Predicted lines).

    Dev-only fields (CFE_UPPER/LOWER/CONFIDENCE, algo) are deliberately
    excluded. Group mapping:
        1 = passengers IN, 2 = passengers OUT, 3 = cargo IN, 4 = cargo OUT.
    """
    with _lock:
        if _df is None:
            return []
        df = _df.copy()

    if "GROUP" not in df.columns:
        return []

    if port_cd is not None:
        df = df[df["PORT_CD"] == port_cd]
    if group is not None:
        df = df[df["GROUP"] == group]
    if date_from:
        df = df[df["DATE_STR"] >= date_from]
    if date_to:
        df = df[df["DATE_STR"] <= date_to]

    df = df.sort_values(["PORT_CD", "GROUP", "DATE"])

    def _direction(g: int) -> str:
        return "in" if g in (1, 3) else "out"

    def _segment(g: int) -> str:
        return "passengers" if g in (1, 2) else "cargo"

    out: list[dict] = []
    for _, r in df.iterrows():
        g = int(r.get("GROUP", 0) or 0)
        if g not in (1, 2, 3, 4):
            continue
        pred = r.get("PREDICTED")
        act = r.get("ACTUAL")
        out.append({
            "port_cd": int(r["PORT_CD"]) if pd.notna(r.get("PORT_CD")) else 0,
            "date": str(r["DATE_STR"]),
            "group": g,
            "direction": _direction(g),
            "segment": _segment(g),
            "predicted": float(pred) if pd.notna(pred) else None,
            "actual": float(act) if pd.notna(act) else None,
        })
    return out


def get_date_range() -> tuple[str, str] | None:
    with _lock:
        if _df is None or "DATE_STR" not in _df.columns:
            return None
        return str(_df["DATE_STR"].min()), str(_df["DATE_STR"].max())


def get_row_count() -> int:
    with _lock:
        return len(_df) if _df is not None else 0
