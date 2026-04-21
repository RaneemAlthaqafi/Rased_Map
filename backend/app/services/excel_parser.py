"""
Parse the RASED traffic Excel into a normalised pandas DataFrame.
Handles various layouts: headers on row 0 or deeper, multiple sheets,
Arabic/English column names, extra whitespace, etc.
"""
from __future__ import annotations

from pathlib import Path

import pandas as pd


# Column aliases — the Excel might use any of these names for a given field.
_ALIASES: dict[str, list[str]] = {
    "DATE": ["DATE", "التاريخ", "DATES", "DT"],
    "PORT_CD": ["PORT_CD", "PORT_CODE", "رمز_المنفذ", "PORTCD"],
    "PORT_NAME": ["PORT_NAME", "PORTNAME", "اسم_المنفذ", "PORT"],
    "VOLUME": ["VOLUME", "VOL", "الحجم", "TOTAL_VOLUME"],
    "SEGMENT": ["SEGMENT", "SEG", "القطاع"],
    "ARRIVAL": ["ARRIVAL", "FROM", "الوصول"],
    "DEPARTURE": ["DEPARTURE", "TO", "المغادرة"],
    "LATITUDE": ["LATITUDE", "LAT"],
    "LONGITUDE": ["LONGITUDE", "LNG", "LON", "LONG"],
    # New forecast-file schema
    "SERIES_ID": ["SERIES_ID", "SERIESID", "SERIES"],
    "GROUP": ["GROUP", "GROUP_ID"],
    "PREDICTED": ["BEST PREDICTIONS #", "BESTPREDICTIONS", "PREDICTED", "PREDICTION"],
    "BEST_ALGO": ["BEST PREDICTIONS ALGO", "BEST_PREDICTIONS_ALGO"],
    "ACTUAL": ["ACTUAL", "ACTUALS", "القيم الفعلية"],
}


def _safe_float(val: object) -> float | None:
    if val is None or val == "" or val == ".":
        return None
    try:
        return float(val)
    except (ValueError, TypeError):
        return None


def _find_header_row(path: Path, sheet: str | int = 0, max_scan: int = 20) -> int:
    """Scan the first *max_scan* rows of *sheet* looking for a row that
    contains 'DATE' (or an alias). Returns the 0-based row index."""
    raw = pd.read_excel(path, sheet_name=sheet, header=None, nrows=max_scan, engine="openpyxl")
    target_words = {"DATE", "VOLUME", "PORT_CD", "PORT_NAME", "PORT_CODE", "SERIES_ID", "التاريخ", "الحجم"}
    for i, row in raw.iterrows():
        cells = {str(c).strip().upper() for c in row.values if pd.notna(c)}
        if cells & target_words:
            return int(i)  # type: ignore[arg-type]
    return 0  # fallback: assume first row is the header


def _resolve_aliases(columns: list[str]) -> list[str]:
    """Replace known aliases with canonical column names."""
    lookup: dict[str, str] = {}
    for canonical, aliases in _ALIASES.items():
        for alias in aliases:
            lookup[alias] = canonical
    return [lookup.get(c, c) for c in columns]


def parse_excel(path: Path) -> pd.DataFrame:
    """Read the forecasting file (.xlsx, .xls, or .csv) and return a tidy DataFrame.

    For Excel: tries every sheet and picks the one with a DATE column.
    For CSV: reads directly. Auto-detects the header row in both cases.
    """
    suffix = path.suffix.lower()

    # ── CSV fast-path ──────────────────────────────────────────────────────
    if suffix == ".csv":
        return _parse_csv(path)

    # ── Excel ──────────────────────────────────────────────────────────────
    xl = pd.ExcelFile(path, engine="openpyxl")
    sheets = xl.sheet_names

    last_error = "No sheets found in the workbook."

    for sheet in sheets:
        try:
            header_row = _find_header_row(path, sheet)
            df = pd.read_excel(path, sheet_name=sheet, header=header_row, engine="openpyxl")

            # Normalise column names: strip whitespace, uppercase, resolve aliases.
            df.columns = _resolve_aliases([str(c).strip().upper() for c in df.columns])

            # Drop completely empty rows.
            df = df.dropna(how="all")

            if "DATE" not in df.columns:
                last_error = f"Sheet '{sheet}': column 'DATE' not found. Columns: {list(df.columns)[:15]}"
                continue

            # Parse DATE.
            df["DATE"] = pd.to_datetime(df["DATE"], errors="coerce", dayfirst=True)
            df = df.dropna(subset=["DATE"])
            if df.empty:
                last_error = f"Sheet '{sheet}': DATE column exists but all values are invalid."
                continue

            df["DATE_STR"] = df["DATE"].dt.strftime("%Y-%m-%d")

            # Coerce numeric columns that might have '.' for missing.
            float_cols = [
                "VOLUME", "STEADY_VOLUME", "RETURN_VOLUME",
                "RETURN_LAG1", "RETURN_LAG2", "RETURN_LAG3", "RETURN_LAG4",
                "RETURN_LAG5", "RETURN_LAG6", "RETURN_LAG7",
                "TAVG", "TMIN", "TMAX", "WSPD", "PRCP", "RAIN_FALL",
                # New forecast-file numeric columns
                "PREDICTED", "ACTUAL", "CFE_UPPER", "CFE_LOWER", "CFE_CONFIDENCE",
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

            # PORT_CD as int, LAT/LNG as float — clean bad values like '.'
            if "PORT_CD" in df.columns:
                df["PORT_CD"] = pd.to_numeric(df["PORT_CD"], errors="coerce")
            if "GROUP" in df.columns:
                df["GROUP"] = pd.to_numeric(df["GROUP"], errors="coerce").fillna(0).astype(int)
            for coord in ("LATITUDE", "LONGITUDE"):
                if coord in df.columns:
                    df[coord] = df[coord].apply(_safe_float)
            geo_cols = [c for c in ("PORT_CD", "LATITUDE", "LONGITUDE") if c in df.columns]
            if geo_cols:
                df = df.dropna(subset=geo_cols)

            print(f"[excel_parser] Parsed sheet '{sheet}': {len(df)} rows, columns: {list(df.columns)[:15]}...")
            return df

        except Exception as e:
            last_error = f"Sheet '{sheet}': {e}"
            continue

    raise ValueError(f"Could not find a valid data sheet with a DATE column. Last error: {last_error}")


def _parse_csv(path: Path) -> pd.DataFrame:
    """Parse a CSV file with the same column expectations as the Excel path."""
    # Try common encodings.
    for enc in ("utf-8", "utf-8-sig", "cp1256", "latin-1"):
        try:
            df = pd.read_csv(path, encoding=enc)
            break
        except (UnicodeDecodeError, Exception):
            continue
    else:
        raise ValueError("Could not decode the CSV file with any known encoding.")

    df.columns = _resolve_aliases([str(c).strip().upper() for c in df.columns])
    df = df.dropna(how="all")

    if "DATE" not in df.columns:
        raise ValueError(f"Column 'DATE' not found in the CSV. Columns: {list(df.columns)[:15]}")

    df["DATE"] = pd.to_datetime(df["DATE"], errors="coerce", dayfirst=True)
    df = df.dropna(subset=["DATE"])
    df["DATE_STR"] = df["DATE"].dt.strftime("%Y-%m-%d")

    float_cols = [
        "VOLUME", "STEADY_VOLUME", "RETURN_VOLUME",
        "RETURN_LAG1", "RETURN_LAG2", "RETURN_LAG3", "RETURN_LAG4",
        "RETURN_LAG5", "RETURN_LAG6", "RETURN_LAG7",
        "TAVG", "TMIN", "TMAX", "WSPD", "PRCP", "RAIN_FALL",
        "PREDICTED", "ACTUAL", "CFE_UPPER", "CFE_LOWER", "CFE_CONFIDENCE",
    ]
    for col in float_cols:
        if col in df.columns:
            df[col] = df[col].apply(_safe_float)

    if "GROUP" in df.columns:
        df["GROUP"] = pd.to_numeric(df["GROUP"], errors="coerce").fillna(0).astype(int)

    flag_cols = ["RAMADAN", "EID_UL_FITR", "EID_UL_ADHA", "KSA_HOLIDAY", "SALARY_WEEK"]
    for col in flag_cols:
        if col in df.columns:
            df[col] = pd.to_numeric(df[col], errors="coerce").fillna(0).astype(int)

    if "PORT_CD" in df.columns:
        df["PORT_CD"] = pd.to_numeric(df["PORT_CD"], errors="coerce")
    for coord in ("LATITUDE", "LONGITUDE"):
        if coord in df.columns:
            df[coord] = df[coord].apply(_safe_float)
    geo_cols = [c for c in ("PORT_CD", "LATITUDE", "LONGITUDE") if c in df.columns]
    if geo_cols:
        df = df.dropna(subset=geo_cols)

    print(f"[excel_parser] Parsed CSV: {len(df)} rows, columns: {list(df.columns)[:15]}...")
    return df
