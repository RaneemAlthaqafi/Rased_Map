"""
Parse the RASED traffic Excel into a normalised pandas DataFrame.
Handles the column layout the forecasting team provides.
"""
from __future__ import annotations

from pathlib import Path

import pandas as pd


def _safe_float(val: object) -> float | None:
    """Convert a cell value to float, returning None for missing/invalid."""
    if val is None or val == "" or val == ".":
        return None
    try:
        return float(val)
    except (ValueError, TypeError):
        return None


def parse_excel(path: Path) -> pd.DataFrame:
    """Read the forecasting Excel and return a tidy DataFrame.

    Expected columns (subset — extras are kept but not required):
        SERIES, PORT_NAME, PORT_CD, GROUP, SEGMENT, ARRIVAL, DEPARTURE,
        LATITUDE, LONGITUDE, DATE, VOLUME, STEADY_VOLUME, RETURN_VOLUME,
        RETURN_LAG1..7, TAVG, TMIN, TMAX, WSPD, PRCP, RAIN_FALL,
        RAMADAN, EID_UL_FITR, EID_UL_ADHA, KSA_HOLIDAY, SALARY_WEEK, ...
    """
    df = pd.read_excel(path, engine="openpyxl")

    # Normalise column names: strip whitespace, uppercase.
    df.columns = [str(c).strip().upper() for c in df.columns]

    # Ensure DATE is a proper datetime.
    if "DATE" in df.columns:
        df["DATE"] = pd.to_datetime(df["DATE"], errors="coerce", dayfirst=True)
        df = df.dropna(subset=["DATE"])
        df["DATE_STR"] = df["DATE"].dt.strftime("%Y-%m-%d")
    else:
        raise ValueError("Column 'DATE' not found in the uploaded file.")

    # Coerce numeric columns that might have '.' for missing.
    float_cols = [
        "VOLUME", "STEADY_VOLUME", "RETURN_VOLUME",
        "RETURN_LAG1", "RETURN_LAG2", "RETURN_LAG3", "RETURN_LAG4",
        "RETURN_LAG5", "RETURN_LAG6", "RETURN_LAG7",
        "TAVG", "TMIN", "TMAX", "WSPD", "PRCP", "RAIN_FALL",
    ]
    for col in float_cols:
        if col in df.columns:
            df[col] = df[col].apply(_safe_float)

    # Coerce flag columns to int.
    flag_cols = [
        "RAMADAN", "EID_UL_FITR", "EID_UL_ADHA", "KSA_HOLIDAY",
        "SALARY_WEEK",
    ]
    for col in flag_cols:
        if col in df.columns:
            df[col] = pd.to_numeric(df[col], errors="coerce").fillna(0).astype(int)

    # PORT_CD as int.
    if "PORT_CD" in df.columns:
        df["PORT_CD"] = pd.to_numeric(df["PORT_CD"], errors="coerce")

    return df
