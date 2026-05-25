from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path
from typing import Iterable
import csv

import pandas as pd

SUPPORTED_EXTENSIONS = {".csv", ".xlsx", ".xls"}
EXPECTED_GROUPS = {1, 2, 3, 4}

SCHEMAS: dict[str, set[str]] = {
    "actuals": {
        "SERIES",
        "PORT_NAME",
        "PORT_CD",
        "GROUP",
        "SEGMENT",
        "ARRIVAL",
        "DEPARTURE",
        "LATITUDE",
        "LONGITUDE",
        "DATE",
        "VOLUME",
    },
    "hourly": {
        "PORT_CD",
        "DDATE",
        "HHOUR",
        "GGROUP",
        "FF",
        "RATIO",
        "TOTAL_PREDICT",
        "PREDICT",
        "TRAN_TYPE_NAME",
    },
    "aligned": {
        "DATE",
        "PORT_CODE",
        "GROUP",
        "SOURCE",
        "CFE_UPPER",
        "CFE_LOWER",
        "PROD_BEST_FORECAST",
    },
    "events": {
        "DATE",
        "DAY",
        "COUNTRY",
        "EVENT_TYPE",
        "EVENT_BEHAVIOR",
        "EVENT_NAME",
        "DAY_NUMBER",
        "EVENT_CATEGORY_NEW",
    },
}

DATE_COLUMNS = {"actuals": "DATE", "hourly": "DDATE", "aligned": "DATE", "events": "DATE"}
GROUP_COLUMNS = {"actuals": "GROUP", "hourly": "GGROUP", "aligned": "GROUP"}
NUMERIC_COLUMNS = {
    "actuals": {"PORT_CD", "GROUP", "LATITUDE", "LONGITUDE", "VOLUME"},
    "hourly": {"PORT_CD", "HHOUR", "GGROUP", "FF", "RATIO", "TOTAL_PREDICT", "PREDICT"},
    "aligned": {"PORT_CODE", "GROUP", "CFE_UPPER", "CFE_LOWER", "PROD_BEST_FORECAST"},
    "events": {"DAY_NUMBER"},
}


@dataclass(frozen=True)
class ValidationResult:
    valid: bool
    schema: str
    columns: list[str]
    rows: int
    errors: list[str]
    header_row: int | None = None


def normalize_column(value: object) -> str:
    return str(value).strip().upper().replace(" ", "_")


def _excel_engine(path: Path) -> str | None:
    if path.suffix.lower() == ".xlsx":
        return "openpyxl"
    if path.suffix.lower() == ".xls":
        return "xlrd"
    return None


def _read_header_candidates(path: Path, max_scan: int = 30) -> list[list[str]]:
    if path.suffix.lower() == ".csv":
        for enc in ("utf-8", "utf-8-sig", "cp1256", "latin-1"):
            try:
                with path.open("r", encoding=enc, newline="") as handle:
                    reader = csv.reader(handle)
                    rows: list[list[str]] = []
                    for _, row in zip(range(max_scan), reader):
                        rows.append([normalize_column(c) for c in row if str(c).strip()])
                    return rows
            except Exception:
                continue
        return []

    try:
        raw = pd.read_excel(
            path,
            header=None,
            nrows=max_scan,
            engine=_excel_engine(path),
        )
    except Exception:
        return []
    return [[normalize_column(c) for c in row.values if pd.notna(c)] for _, row in raw.iterrows()]


def locate_header_row(path: Path, schema: str | None = None) -> tuple[int | None, str]:
    candidates = _read_header_candidates(path)
    best: tuple[int | None, str, int] = (None, "unknown", 0)
    schemas: Iterable[str] = [schema] if schema else SCHEMAS.keys()
    for idx, cols_list in enumerate(candidates):
        cols = set(cols_list)
        for name in schemas:
            if name is None:
                continue
            score = len(SCHEMAS[name] & cols)
            if score > best[2]:
                best = (idx, name, score)
            if SCHEMAS[name].issubset(cols):
                return idx, name
    return (best[0], best[1]) if best[2] >= 3 else (None, "unknown")


def read_export(path: Path, schema: str | None = None) -> tuple[pd.DataFrame, int, str]:
    header_row, detected = locate_header_row(path, schema=schema)
    if header_row is None:
        raise ValueError("Could not locate a valid data header row.")

    if path.suffix.lower() == ".csv":
        last_error: Exception | None = None
        for enc in ("utf-8", "utf-8-sig", "cp1256", "latin-1"):
            try:
                df = pd.read_csv(path, header=header_row, encoding=enc, engine="python")
                break
            except Exception as exc:
                last_error = exc
        else:
            raise ValueError(f"Could not read CSV export: {last_error}")
    else:
        df = pd.read_excel(path, header=header_row, engine=_excel_engine(path))

    df.columns = [normalize_column(c) for c in df.columns]
    df = df.dropna(how="all")
    if df.empty:
        raise ValueError("File has a header but no data rows.")
    return df, header_row, detected


def detect_schema(path: Path) -> str:
    try:
        _, detected = locate_header_row(path)
        return detected
    except Exception:
        return "unknown"


def validate_file(path: Path, expected_type: str | None = None) -> ValidationResult:
    errors: list[str] = []
    columns: list[str] = []
    rows = 0
    schema = expected_type or "unknown"
    header_row: int | None = None

    if not path.exists():
        return ValidationResult(False, schema, columns, rows, ["File does not exist."], header_row)
    if not path.is_file():
        return ValidationResult(False, schema, columns, rows, ["Path is not a file."], header_row)
    if path.suffix.lower() not in SUPPORTED_EXTENSIONS:
        return ValidationResult(False, schema, columns, rows, [f"Unsupported extension: {path.suffix}"], header_row)
    if path.stat().st_size == 0:
        return ValidationResult(False, schema, columns, rows, ["File is empty."], header_row)
    if expected_type and expected_type not in SCHEMAS:
        return ValidationResult(False, schema, columns, rows, [f"Unknown expected type: {expected_type}"], header_row)

    try:
        df, header_row, detected = read_export(path, expected_type)
        schema = expected_type or detected
        columns = list(df.columns)
        rows = int(len(df))
    except Exception as exc:
        return ValidationResult(False, schema, columns, rows, [str(exc)], header_row)

    if schema not in SCHEMAS:
        errors.append("Schema could not be detected.")
        return ValidationResult(False, schema, columns, rows, errors, header_row)

    missing = sorted(SCHEMAS[schema] - set(columns))
    if missing:
        errors.append(f"Missing required columns: {missing}")

    date_col = DATE_COLUMNS[schema]
    if date_col in df.columns:
        dates = pd.to_datetime(df[date_col], errors="coerce")
        if dates.notna().sum() == 0:
            errors.append(f"{date_col} does not contain parseable dates.")
        elif dates.notna().mean() < 0.95:
            errors.append(f"{date_col} has too many unparseable dates.")

    group_col = GROUP_COLUMNS.get(schema)
    if group_col and group_col in df.columns:
        groups = pd.to_numeric(df[group_col], errors="coerce")
        bad = groups.dropna()[~groups.dropna().astype(int).isin(EXPECTED_GROUPS)]
        if groups.isna().any() or len(bad) > 0:
            errors.append(f"{group_col} must contain only 1, 2, 3, or 4.")

    if schema == "hourly" and "HHOUR" in df.columns:
        hours = pd.to_numeric(df["HHOUR"], errors="coerce")
        if hours.isna().any() or not hours.dropna().between(0, 23).all():
            errors.append("HHOUR must be numeric and in the range 0..23.")

    for col in NUMERIC_COLUMNS[schema] & set(df.columns):
        values = pd.to_numeric(df[col], errors="coerce")
        if values.notna().sum() == 0:
            errors.append(f"{col} does not contain numeric values.")
        elif values.notna().mean() < 0.95:
            errors.append(f"{col} has too many non-numeric values.")

    return ValidationResult(not errors, schema, columns, rows, errors, header_row)
