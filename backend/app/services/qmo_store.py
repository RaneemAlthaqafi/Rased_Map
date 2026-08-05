"""
QMO resource-board store backed by exported CSV files.

The QMO adapter is intentionally dependency-free and defensive: missing
directories, missing files, unknown columns, and unmapped port names all return
an empty-but-valid board instead of failing the API request.
"""
from __future__ import annotations

import csv
import json
import math
import os
import re
import threading
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Iterable

import pandas as pd

from ..config import DATA_DIR, QMO_DATA_DIR, QMO_SEED_DIR, QMO_UPLOAD_DIR

QMO_LANES_FILENAME = "out_lanes.csv"
QMO_SHIFT_SUMMARY_FILENAME = "out_shift_summary.csv"
KHAFJI_PORT_CD = 44
QMO_MANUAL_RESOURCES_FILENAME = "qmo_manual_resources.json"
QMO_FILES: dict[str, str] = {
    "lanes": QMO_LANES_FILENAME,
    "shift_summary": QMO_SHIFT_SUMMARY_FILENAME,
}

PORT_NAME_ALIASES: dict[int, tuple[str, ...]] = {
    95: ("Al-Haditha", "Al Haditha", "Haditha"),
    90: ("Jadidat Arar", "Jadidah Arar", "Arar"),
    54: ("Al-Durra", "Al Durra", "Durra"),
    51: ("Halat Ammar", "Halet Ammar", "Hala Ammar"),
    35: ("Al-Raqi", "Al-Raq'i", "Al Raqi", "Raqi"),
    44: ("Al-Khafji", "Al Khafji", "Khafji"),
    83: ("King Fahd Causeway", "King Fahad Causeway", "Causeway"),
    41: ("Salwa",),
    31: ("Al-Batha", "Al Batha", "Batha"),
    48: ("Rub al Khali", "Rub' al Khali", "Empty Quarter"),
    66: ("Al-Wadiah", "Al Wadiah", "Wadiah"),
}

PORT_CODE_KEYS = ("PORT_CD", "PORT_CODE", "PORTCODE", "PORT_ID", "PORTID")
PORT_NAME_KEYS = (
    "PORT_NAME",
    "PORT_NAME_EN",
    "PORT_EN",
    "PORT_NAME_AR",
    "PORT_NM",
    "PORTNAME",
    "LAND_PORT",
)
DATE_KEYS = (
    "DATE",
    "DDATE",
    "DAY",
    "METRIC_DATE",
    "OP_DATE",
    "OPERATION_DATE",
    "BUSINESS_DATE",
    "SERVICE_DATE",
    "SHIFT_DATE",
    "RUN_DATE",
)
HOUR_KEYS = ("PEAK_HOUR", "HOUR", "HHOUR", "PEAK_HHOUR", "START_HOUR")
READINESS_KEYS = (
    "READINESS_SCORE",
    "RESOURCE_READINESS_SCORE",
    "READINESS",
    "READY_SCORE",
    "SCORE",
)
RISK_KEYS = ("RISK_LEVEL", "RISK", "SEVERITY", "STATUS", "RAG", "STATUS_COLOR")
LANE_TYPE_KEYS = (
    "PEAK_LANE_TYPE",
    "LANE_TYPE",
    "LANE_TYPE_TRUCKS_PASSENGER_VEHICLES",
    "LANE_CATEGORY",
    "LANE_CLASS",
    "TYPE",
    "SEGMENT",
)
DIRECTION_KEYS = ("PEAK_DIRECTION", "JOURNEY_DIRECTION", "DIRECTION", "DIR", "FLOW", "IN_OUT")
STAGE_KEYS = (
    "BOTTLENECK_STAGE",
    "STAGE_IN_CORRECT_ORDER",
    "STAGE",
    "STAGE_NAME",
    "PROCESS_STAGE",
    "QUEUE_STAGE",
)
BOTTLENECK_TYPE_KEYS = (
    "BOTTLENECK_TYPE",
    "BOTTLENECK",
    "LIMITING_FACTOR",
    "CONSTRAINT_TYPE",
    "RESOURCE_TYPE",
)
CURRENT_LANES_KEYS = (
    "CURRENT_LANES",
    "CURRENT_LANES_TOTAL",
    "OPEN_LANES",
    "ACTIVE_LANES",
    "LANES_CURRENT",
    "LANES_OPEN",
    "LANE_COUNT",
    "CURRENT_LANE_COUNT",
)
NEEDED_LANES_KEYS = (
    "NUMBER_OF_LANES",
)
EXTRA_LANES_KEYS = (
    "EXTRA_LANES",
    "ADDITIONAL_LANES",
    "LANES_EXTRA",
    "LANE_GAP",
    "LANES_GAP",
)
CURRENT_EMPLOYEE_KEYS = (
    "CURRENT_EMPLOYEES",
    "CURRENT_STAFF",
    "STAFF_CURRENT",
    "EMPLOYEES",
    "TOTAL_EMPLOYEES",
    "STAFF_COUNT",
    "HEADCOUNT",
    "CURRENT_EMPLOYEE_COUNT",
    "AVAILABLE_MANPOWER",
)
NEEDED_EMPLOYEE_KEYS = (
    "EMPLOYEE_ASSIGNED",
    "EMPLOYEES_ASSIGNED",
)
EXTRA_EMPLOYEE_KEYS = (
    "EXTRA_EMPLOYEES",
    "ADDITIONAL_EMPLOYEES",
    "EXTRA_STAFF",
    "STAFF_EXTRA",
    "STAFF_GAP",
    "EMPLOYEE_GAP",
)
UTILIZATION_KEYS = (
    "UTILIZATION_PCT",
    "UTILIZATION_PERCENT",
    "UTIL_PCT",
    "UTILIZATION",
    "OCCUPANCY_PCT",
    "LOAD_PCT",
    "LOAD",
    "OPERATIONAL_LOAD",
)
WAIT_P90_KEYS = (
    "WAIT_P90_MIN",
    "P90_WAIT_MIN",
    "WAIT_P90",
    "P90_WAIT",
    "P90_WAIT_MINS",
    "WAIT_TIME_P90",
    "WAIT_MIN_P90",
)
PCT_WITH_WAIT_KEYS = (
    "PCT_WITH_WAIT",
    "PERCENT_WITH_WAIT",
    "WAIT_PCT",
    "WITH_WAIT_PCT",
    "WAIT_SHARE",
    "QUEUE_PCT",
)
DEMAND_KEYS = (
    "DEMAND",
    "VOLUME",
    "VEHICLES",
    "FORECAST_VOLUME",
    "FORECAST_LOAD",
    "ARRIVALS",
    "COUNT",
    "TOTAL_VOLUME",
    "STAGE_VOLUME",
    "EFFECTIVE_VOLUME",
)
CAPACITY_KEYS = (
    "CAPACITY",
    "LANE_CAPACITY",
    "HOURLY_CAPACITY",
    "MAX_CAPACITY",
    "THROUGHPUT",
)
CAPACITY_PER_LANE_KEYS = ("CAPACITY_PER_LANE", "LANE_THROUGHPUT", "SERVICE_RATE")
SHIFT_ID_KEYS = ("SHIFT_ID", "SHIFT", "SHIFT_NO", "SHIFT_NUMBER")
SHIFT_NAME_KEYS = ("SHIFT_NAME", "SHIFT_LABEL", "SHIFT")
SHIFT_NAME_EN_KEYS = ("SHIFT_NAME_EN", "SHIFT_LABEL_EN", "SHIFT_EN")
SHIFT_START_KEYS = ("START_TIME", "SHIFT_START", "START")
SHIFT_END_KEYS = ("END_TIME", "SHIFT_END", "END")
CHECKPOINT_KEYS = (
    "CHECKPOINT_ALLOCATION",
    "CHECKPOINTS",
    "CHECKPOINT_STAFF",
    "CP_ALLOCATION",
)
XRAY_KEYS = ("XRAY_ALLOCATION", "XRAY", "XRAY_STAFF", "X_RAY", "X_RAY_ALLOCATION")
RECOMMENDATION_TITLE_KEYS = (
    "TITLE",
    "RECOMMENDATION",
    "RECOMMENDATION_TITLE",
    "ACTION_TITLE",
    "MESSAGE",
)
RECOMMENDATION_ACTION_KEYS = (
    "ACTION",
    "RECOMMENDED_ACTION",
    "DETAIL",
    "DESCRIPTION",
    "RECOMMENDATION_TEXT",
)
PRIORITY_KEYS = ("PRIORITY", "URGENCY", "SEVERITY", "RISK_LEVEL", "RISK")
REASON_KEYS = ("REASON", "WHY", "RATIONALE", "CAUSE")
IMPACT_KEYS = ("IMPACT", "EXPECTED_IMPACT", "BENEFIT")

_CAMEL_RE = re.compile(r"(?<=[a-z0-9])(?=[A-Z])")
_NON_KEY_RE = re.compile(r"[^0-9A-Za-z]+")
_NUMBER_RE = re.compile(r"[-+]?\d+(?:\.\d+)?")
_ARABIC_DIGITS = str.maketrans(
    {
        "\u0660": "0",
        "\u0661": "1",
        "\u0662": "2",
        "\u0663": "3",
        "\u0664": "4",
        "\u0665": "5",
        "\u0666": "6",
        "\u0667": "7",
        "\u0668": "8",
        "\u0669": "9",
        "\u066c": ",",
        "\u066b": ".",
    }
)


@dataclass(frozen=True)
class _CsvCacheEntry:
    mtime_ns: int
    size: int
    rows: tuple[dict[str, str], ...]


_cache_lock = threading.Lock()
_csv_cache: dict[Path, _CsvCacheEntry] = {}
_manual_resources_lock = threading.Lock()

SHIFT_DEFS = (
    {
        "shiftId": "1",
        "shiftName": "\u0627\u0644\u0645\u0646\u0627\u0648\u0628\u0629 \u0627\u0644\u0623\u0648\u0644\u0649",
        "shiftNameEn": "Shift 1",
        "timeRange": "07:00 - 15:00",
    },
    {
        "shiftId": "2",
        "shiftName": "\u0627\u0644\u0645\u0646\u0627\u0648\u0628\u0629 \u0627\u0644\u062b\u0627\u0646\u064a\u0629",
        "shiftNameEn": "Shift 2",
        "timeRange": "15:00 - 23:00",
    },
    {
        "shiftId": "3",
        "shiftName": "\u0627\u0644\u0645\u0646\u0627\u0648\u0628\u0629 \u0627\u0644\u062b\u0627\u0644\u062b\u0629",
        "shiftNameEn": "Shift 3",
        "timeRange": "23:00 - 07:00",
    },
)


def qmo_lanes_status() -> dict:
    rows, path = _read_qmo_file(QMO_LANES_FILENAME)
    dates = sorted({date for row in rows if (date := _row_date(row)) is not None})
    ports = {
        _pick_text([row], PORT_NAME_KEYS) or str(_row_port_cd(row) or "")
        for row in rows
    }
    ports.discard("")
    return {
        "loaded": bool(rows),
        "rows": len(rows),
        "ports_found": len(ports),
        "date_range": f"{dates[0]} to {dates[-1]}" if dates else "-",
        "source_file": QMO_LANES_FILENAME,
        "storage_path": str(path) if path else None,
    }


def publish_lanes_upload(upload_path: Path) -> dict:
    """Validate and publish an uploaded QMO out_lanes file as canonical CSV."""
    data_dir = _qmo_upload_dir()
    data_dir.mkdir(parents=True, exist_ok=True)

    df = _read_upload_dataframe(upload_path)
    df = df.dropna(how="all").dropna(axis=1, how="all")
    if df.empty:
        raise ValueError("QMO lanes file is empty.")

    df.columns = [str(col).strip() for col in df.columns]
    tmp_path = data_dir / f".{QMO_LANES_FILENAME}.uploading"
    final_path = data_dir / QMO_LANES_FILENAME
    df.to_csv(tmp_path, index=False, encoding="utf-8-sig")
    rows = _read_csv(tmp_path)
    _validate_lanes_rows(rows)
    tmp_path.replace(final_path)

    with _cache_lock:
        _csv_cache.pop(final_path, None)

    return qmo_lanes_status()


def _utc_timestamp() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def _manual_resources_path() -> Path:
    return Path(os.getenv("RASED_QMO_MANUAL_RESOURCES_FILE", str(DATA_DIR / QMO_MANUAL_RESOURCES_FILENAME)))


def _normalize_manual_shift_id(value: object) -> str:
    text = _normalize_label(value).lower()
    number = _to_int(text)
    if number in (1, 2, 3):
        return str(number)
    if "2" in text or "second" in text or "\u0627\u0644\u062b\u0627\u0646\u064a\u0629" in text:
        return "2"
    if "3" in text or "third" in text or "night" in text or "\u0627\u0644\u062b\u0627\u0644\u062b\u0629" in text:
        return "3"
    return "1"


def _manual_resources_key(port_cd: int, date: str) -> str:
    return f"{int(port_cd)}:{date}"


def _read_manual_resources_file() -> dict:
    path = _manual_resources_path()
    if not path.exists():
        return {"overrides": {}}
    try:
        payload = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return {"overrides": {}}
    if not isinstance(payload, dict):
        return {"overrides": {}}
    if not isinstance(payload.get("overrides"), dict):
        payload["overrides"] = {}
    return payload


def _write_manual_resources_file(payload: dict) -> None:
    path = _manual_resources_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = path.with_suffix(f"{path.suffix}.tmp")
    tmp_path.write_text(
        json.dumps(payload, ensure_ascii=False, indent=2, sort_keys=True),
        encoding="utf-8",
    )
    tmp_path.replace(path)


def get_manual_resource_overrides(port_cd: int, date: str) -> dict:
    key = _manual_resources_key(port_cd, date)
    with _manual_resources_lock:
        payload = _read_manual_resources_file()
        raw = payload.get("overrides", {}).get(key, {})
        overrides = [item for item in raw.values() if isinstance(item, dict)] if isinstance(raw, dict) else []
    return {
        "port_cd": int(port_cd),
        "date": date,
        "overrides": sorted(overrides, key=lambda item: str(item.get("shift_id", ""))),
    }


def _clean_manual_resource_rows(rows: Iterable[dict]) -> list[dict]:
    clean_rows: list[dict] = []
    for item in rows:
        if not isinstance(item, dict):
            continue
        row_id = str(item.get("rowId") or item.get("row_id") or "").strip()
        shift_id = _normalize_manual_shift_id(item.get("shiftId") or item.get("shift_id"))
        if not row_id or shift_id not in {"1", "2", "3"}:
            continue
        raw_employees = item.get("recommendedEmployees")
        if raw_employees is None:
            raw_employees = item.get("recommended_employees")
        raw_lanes = item.get("recommendedLanes")
        if raw_lanes is None:
            raw_lanes = item.get("recommended_lanes")
        recommended_employees = _to_int(raw_employees)
        recommended_lanes = _to_int(raw_lanes)
        if recommended_employees is None:
            continue
        clean_rows.append(
            {
                "rowId": row_id,
                "shiftId": shift_id,
                "recommendedEmployees": max(0, int(recommended_employees)),
                "recommendedLanes": max(0, int(recommended_lanes)) if recommended_lanes is not None else None,
            }
        )
    return clean_rows


def _manual_resource_row_map(port_cd: int, date: str) -> dict[tuple[str, str], dict]:
    listed = get_manual_resource_overrides(port_cd=port_cd, date=date)
    rows: dict[tuple[str, str], dict] = {}
    for override in listed.get("overrides", []):
        for item in override.get("rows") or []:
            if not isinstance(item, dict):
                continue
            row_id = str(item.get("rowId") or "").strip()
            shift_id = str(item.get("shiftId") or "").strip()
            if row_id and shift_id:
                rows[(row_id, shift_id)] = item
    return rows


def _apply_manual_resource_rows(table_rows: list[dict], port_cd: int, date: str) -> None:
    overrides = _manual_resource_row_map(port_cd=port_cd, date=date)
    if not overrides:
        return
    for row in table_rows:
        row_id = str(row.get("rowId") or "")
        for cell in row.get("shifts", []):
            if not isinstance(cell, dict):
                continue
            override = overrides.get((row_id, str(cell.get("shiftId") or "")))
            if not override:
                continue
            employees = _to_int(override.get("recommendedEmployees"))
            if employees is not None:
                cell["recommendedEmployees"] = max(0, employees)
                current = _to_int(cell.get("currentEmployees"))
                cell["extraEmployees"] = max(0, employees - current) if current is not None else None
            lanes = _to_int(override.get("recommendedLanes"))
            if lanes is not None:
                cell["recommendedLanes"] = max(0, lanes)
                current_lanes = _to_int(cell.get("currentLanes"))
                cell["extraLanes"] = max(0, lanes - current_lanes) if current_lanes is not None else None


def save_manual_resource_override(
    *,
    port_cd: int,
    date: str,
    shift_id: str | None = None,
    resources: dict[str, int] | None = None,
    rows: list[dict] | None = None,
    notes: str | None = None,
) -> dict:
    if int(port_cd) != KHAFJI_PORT_CD:
        raise ValueError("Manual resource entry is only enabled for Al-Khafji.")

    clean_rows = _clean_manual_resource_rows(rows or [])
    clean_shift_id = _normalize_manual_shift_id(shift_id or (clean_rows[0]["shiftId"] if clean_rows else "1"))
    clean_resources = None
    if resources is not None:
        clean_resources = {
            "passports": max(0, int(resources.get("passports", 0))),
            "vehicles": max(0, int(resources.get("vehicles", 0))),
            "inspection": max(0, int(resources.get("inspection", 0))),
            "cargo": max(0, int(resources.get("cargo", 0))),
        }
    if clean_resources is None and not clean_rows:
        raise ValueError("At least one resource row is required.")

    record = {
        "port_cd": int(port_cd),
        "date": date,
        "shift_id": clean_shift_id,
        "resources": clean_resources,
        "rows": clean_rows,
        "notes": (notes or "").strip() or None,
        "updated_at": _utc_timestamp(),
    }

    key = _manual_resources_key(port_cd, date)
    with _manual_resources_lock:
        payload = _read_manual_resources_file()
        overrides = payload.setdefault("overrides", {})
        date_overrides = overrides.setdefault(key, {})
        if not isinstance(date_overrides, dict):
            date_overrides = {}
            overrides[key] = date_overrides
        date_overrides[clean_shift_id] = record
        _write_manual_resources_file(payload)

    return {
        "success": True,
        "message": "\u062a\u0645 \u062a\u062d\u062f\u064a\u062b \u062a\u0648\u0632\u064a\u0639 \u0627\u0644\u0645\u0648\u0627\u0631\u062f \u0628\u0646\u062c\u0627\u062d",
        "override": record,
    }


def get_resource_table(port_cd: int, date: str) -> dict:
    tables, freshness = _load_tables()
    lane_rows = _filter_rows(tables.get("lanes", []), port_cd, date)
    if not lane_rows:
        return {
            "portName": str(port_cd),
            "sourceFreshness": freshness,
            "hasQmoData": False,
            "date": date,
            "rows": [],
        }

    grouped: dict[tuple[str, str, str], dict[str, object]] = {}
    for row in lane_rows:
        direction_raw = _pick_text([row], DIRECTION_KEYS) or "—"
        direction_en, direction_ar = _direction_labels(direction_raw)
        procedure = _pick_text([row], STAGE_KEYS) or "—"
        suppress_resources = _is_resource_suppressed_procedure(procedure)
        lane_type = _pick_text([row], LANE_TYPE_KEYS)
        key = (direction_en, procedure, lane_type or "")
        entry = grouped.setdefault(
            key,
            {
                "direction": direction_en,
                "directionAr": direction_ar,
                "procedure": procedure,
                "procedureAr": procedure,
                "laneType": lane_type,
                "suppressResources": suppress_resources,
                "shiftRows": {shift["shiftId"]: [] for shift in SHIFT_DEFS},
            },
        )
        shift_id = _row_shift_id(row)
        entry["shiftRows"][shift_id].append(row)  # type: ignore[index,union-attr]

    table_rows: list[dict] = []
    for index, entry in enumerate(grouped.values()):
        shift_rows = entry.pop("shiftRows")  # type: ignore[assignment]
        suppress_resources = bool(entry.pop("suppressResources", False))
        shifts = []
        for shift in SHIFT_DEFS:
            rows = shift_rows.get(shift["shiftId"], [])  # type: ignore[union-attr]
            if not rows:
                shifts.append({**shift, "hour": None})
                continue
            status = _max_risk(_pick_text([row], RISK_KEYS) for row in rows)
            utilization_values = clean_outliers(_row_utilization(row) for row in rows)

            shifts.append(
                {
                    **shift,
                    "hour": None,
                    "currentLanes": None if suppress_resources else _max_int(rows, CURRENT_LANES_KEYS),
                    "recommendedLanes": None if suppress_resources else _max_int(rows, NEEDED_LANES_KEYS),
                    "extraLanes": None if suppress_resources else _max_int(rows, EXTRA_LANES_KEYS),
                    "currentEmployees": None if suppress_resources else _max_int(rows, CURRENT_EMPLOYEE_KEYS),
                    "recommendedEmployees": None if suppress_resources else _max_int(rows, NEEDED_EMPLOYEE_KEYS),
                    "extraEmployees": None if suppress_resources else _max_int(rows, EXTRA_EMPLOYEE_KEYS),
                    "utilizationPct": None if suppress_resources else _round(max(utilization_values) if utilization_values else None, 1),
                    "status": "not_applicable" if suppress_resources else status,
                }
            )
        table_rows.append(
            {
                "rowId": str(index),
                "hour": None,
                **entry,
                "shifts": shifts,
            }
        )

    table_rows.sort(
        key=lambda item: (
            _direction_sort(str(item["direction"])),
            str(item["procedure"]),
            str(item.get("laneType") or ""),
            int(item.get("rowId") or 0),
        )
    )
    _apply_manual_resource_rows(table_rows, port_cd=port_cd, date=date)
    return {
        "portName": _port_name(lane_rows, port_cd),
        "sourceFreshness": freshness,
        "hasQmoData": True,
        "date": _nearest_available_date(lane_rows, date) or date,
        "rows": table_rows,
    }


def get_resource_board(port_cd: int, date: str) -> dict:
    """Return the QMO resource board for one port/date.

    The function never raises for missing QMO files. For the current staging
    UI, the QMO signal is intentionally scoped to out_lanes.csv only; heavier
    vehicle and stage-level files remain out of the dashboard path.
    """
    tables, freshness = _load_tables()
    lane_rows = _filter_rows(tables.get("lanes", []), port_cd, date)
    shift_rows = _filter_rows(tables.get("shift_summary", []), port_cd, date, keep_undated=True)
    relevant_rows = lane_rows
    if not relevant_rows:
        return _empty_board(port_cd=port_cd, freshness=freshness)

    peak_row = _select_peak_row(lane_rows)
    peak_hour = _row_hour(peak_row) if peak_row is not None else None

    rows_at_peak = _rows_for_hour(lane_rows, peak_hour) if lane_rows else []
    capacity_rows = rows_at_peak or lane_rows

    current_lanes = _sum_group_max(capacity_rows, CURRENT_LANES_KEYS)
    needed_lanes = _sum_group_max(capacity_rows, NEEDED_LANES_KEYS)
    extra_lanes = _sum_group_max(capacity_rows, EXTRA_LANES_KEYS)
    current_employees = _sum_group_max(capacity_rows, CURRENT_EMPLOYEE_KEYS)
    needed_employees = _sum_group_max(capacity_rows, NEEDED_EMPLOYEE_KEYS)
    extra_employees = _sum_group_max(capacity_rows, EXTRA_EMPLOYEE_KEYS)
    if needed_employees is None:
        needed_employees = _sum_group_max(lane_rows, NEEDED_EMPLOYEE_KEYS)
    if extra_employees is None:
        extra_employees = _sum_group_max(lane_rows, EXTRA_EMPLOYEE_KEYS)

    current_lanes, needed_lanes, extra_lanes = _fill_gap(
        current_lanes,
        needed_lanes,
        extra_lanes,
    )
    current_employees, needed_employees, extra_employees = _fill_gap(
        current_employees,
        needed_employees,
        extra_employees,
    )

    utilization_pct = _first_number(capacity_rows, UTILIZATION_KEYS, percent=True)
    if utilization_pct is None:
        utilization_pct = _derive_utilization(capacity_rows or lane_rows, date)

    wait_p90_min = _max_number(capacity_rows, WAIT_P90_KEYS)
    pct_with_wait = _max_number(capacity_rows, PCT_WITH_WAIT_KEYS, percent=True)

    readiness_score = _first_number(capacity_rows, READINESS_KEYS, percent=True)
    if readiness_score is None:
        readiness_score = _compute_readiness(
            utilization_pct=utilization_pct,
            wait_p90_min=wait_p90_min,
            extra_lanes=extra_lanes,
            extra_employees=extra_employees,
        )

    top_recommendations: list[dict] = []
    explicit_risk = _pick_text(capacity_rows, RISK_KEYS)
    risk_level = _risk_level(
        explicit_risk,
        readiness_score=readiness_score,
        utilization_pct=utilization_pct,
        wait_p90_min=wait_p90_min,
        extra_lanes=extra_lanes,
        extra_employees=extra_employees,
    )
    bottleneck_stage = _pick_text(capacity_rows, STAGE_KEYS)
    bottleneck_type = _pick_text(capacity_rows, BOTTLENECK_TYPE_KEYS)
    peak_lane_type = _pick_text(capacity_rows, LANE_TYPE_KEYS)
    peak_direction = _pick_text(capacity_rows, DIRECTION_KEYS)
    if peak_row is not None:
        bottleneck_stage = bottleneck_stage or _pick_text([peak_row], STAGE_KEYS)
        bottleneck_type = bottleneck_type or _pick_text([peak_row], BOTTLENECK_TYPE_KEYS)
        peak_lane_type = peak_lane_type or _pick_text([peak_row], LANE_TYPE_KEYS)
        peak_direction = peak_direction or _pick_text([peak_row], DIRECTION_KEYS)

    return {
        "portName": _port_name(relevant_rows, port_cd),
        "sourceFreshness": freshness,
        "hasQmoData": True,
        "readinessScore": _round(readiness_score),
        "riskLevel": risk_level,
        "peakHour": peak_hour,
        "peakLaneType": _clean_optional_text(peak_lane_type),
        "peakDirection": _clean_optional_text(peak_direction),
        "bottleneckStage": _clean_optional_text(bottleneck_stage),
        "bottleneckType": _clean_optional_text(bottleneck_type),
        "currentLanes": current_lanes,
        "neededLanes": needed_lanes,
        "extraLanes": extra_lanes,
        "currentEmployees": current_employees,
        "neededEmployees": needed_employees,
        "extraEmployees": extra_employees,
        "utilizationPct": _round(utilization_pct),
        "waitP90Min": _round(wait_p90_min),
        "pctWithWait": _round(pct_with_wait),
        "shiftSummary": _build_shift_summary(shift_rows),
        "stagePipeline": _build_stage_pipeline([], [], lane_rows),
        "topRecommendations": top_recommendations,
    }


def qmo_port_exists(port_cd: int) -> bool:
    """Return True only when QMO files contain rows for the selected port."""
    tables, _ = _load_tables()
    for rows in tables.values():
        if any(_row_matches_port(row, port_cd) for row in rows):
            return True
    return False


def qmo_port_name(port_cd: int) -> str | None:
    """Resolve the selected port name from trusted QMO rows when available."""
    tables, _ = _load_tables()
    for rows in tables.values():
        port_rows = [row for row in rows if _row_matches_port(row, port_cd)]
        if port_rows:
            return _port_name(port_rows, port_cd)
    aliases = PORT_NAME_ALIASES.get(port_cd)
    return aliases[0] if aliases else None


def clean_outliers(values: Iterable[float | int | None]) -> list[float]:
    """Remove obvious outliers using IQR, with percentile fallback."""
    finite = sorted(
        float(v)
        for v in values
        if v is not None and math.isfinite(float(v))
    )
    if len(finite) < 4:
        return finite

    q1 = percentile(finite, 25)
    q3 = percentile(finite, 75)
    if q1 is None or q3 is None:
        return finite
    iqr = q3 - q1
    lower = q1 - (1.5 * iqr)
    upper = q3 + (1.5 * iqr)
    cleaned = [v for v in finite if lower <= v <= upper]
    if cleaned:
        return cleaned

    p5 = percentile(finite, 5)
    p95 = percentile(finite, 95)
    if p5 is None or p95 is None:
        return finite
    return [v for v in finite if p5 <= v <= p95]


def percentile(values: Iterable[float | int], pct: float) -> float | None:
    vals = sorted(float(v) for v in values if math.isfinite(float(v)))
    if not vals:
        return None
    if len(vals) == 1:
        return vals[0]
    pct = min(100.0, max(0.0, float(pct)))
    pos = (len(vals) - 1) * (pct / 100.0)
    lo = math.floor(pos)
    hi = math.ceil(pos)
    if lo == hi:
        return vals[int(pos)]
    return vals[lo] + (vals[hi] - vals[lo]) * (pos - lo)


def capacity_baseline(
    rows: Iterable[dict[str, str]],
    target_date: str,
    value_keys: tuple[str, ...] = CAPACITY_KEYS,
) -> float | None:
    """Return an outlier-cleaned weekday/weekend baseline for capacity values."""
    rows_list = list(rows)
    if not rows_list:
        return None

    target_weekend = _is_weekend(target_date)
    bucket_values: list[float] = []
    fallback_values: list[float] = []
    for row in rows_list:
        value = _first_number([row], value_keys)
        if value is None:
            continue
        fallback_values.append(value)
        row_date = _row_date(row)
        if row_date is not None and _is_weekend(row_date) == target_weekend:
            bucket_values.append(value)

    cleaned = clean_outliers(bucket_values or fallback_values)
    if not cleaned:
        return None
    return sum(cleaned) / len(cleaned)


def compute_utilization(demand: float | int | None, capacity: float | int | None) -> float | None:
    if demand is None or capacity is None:
        return None
    demand_f = float(demand)
    capacity_f = float(capacity)
    if not math.isfinite(demand_f) or not math.isfinite(capacity_f) or capacity_f <= 0:
        return None
    return round(max(0.0, demand_f / capacity_f * 100.0), 1)


def _load_tables() -> tuple[dict[str, list[dict[str, str]]], dict[str, str | None]]:
    tables: dict[str, list[dict[str, str]]] = {}
    freshness: dict[str, str | None] = {}
    for key, filename in QMO_FILES.items():
        rows, path = _read_qmo_file(filename)
        tables[key] = rows
        freshness[filename] = _file_freshness(path) if path else None
    return tables, freshness


def _qmo_data_dir() -> Path:
    return Path(os.getenv("RASED_QMO_DATA_DIR", str(QMO_DATA_DIR)))


def _qmo_seed_dir() -> Path:
    return Path(os.getenv("RASED_QMO_SEED_DIR", str(QMO_SEED_DIR)))


def _qmo_upload_dir() -> Path:
    env_upload = os.getenv("RASED_QMO_UPLOAD_DIR")
    if env_upload:
        return Path(env_upload)

    env_data = os.getenv("RASED_QMO_DATA_DIR")
    if env_data and env_data != "/app/qmo-data":
        return Path(env_data)

    return Path(os.getenv("RASED_QMO_UPLOAD_DIR", str(QMO_UPLOAD_DIR)))


def qmo_upload_dir() -> Path:
    return _qmo_upload_dir()


def _qmo_read_dirs() -> list[Path]:
    dirs = [_qmo_upload_dir(), _qmo_data_dir(), _qmo_seed_dir()]
    unique: list[Path] = []
    seen: set[str] = set()
    for path in dirs:
        key = str(path)
        if key in seen:
            continue
        seen.add(key)
        unique.append(path)
    return unique


def _read_qmo_file(filename: str) -> tuple[list[dict[str, str]], Path | None]:
    first_path: Path | None = None
    for data_dir in _qmo_read_dirs():
        path = data_dir / filename
        if first_path is None:
            first_path = path
        rows = _read_csv_cached(path)
        if rows:
            return rows, path
    return [], first_path


def _file_freshness(path: Path | None) -> str | None:
    if path is None:
        return None
    try:
        return datetime.fromtimestamp(path.stat().st_mtime).isoformat(timespec="seconds")
    except OSError:
        return None


def _read_csv_cached(path: Path) -> list[dict[str, str]]:
    try:
        stat = path.stat()
    except OSError:
        return []

    with _cache_lock:
        cached = _csv_cache.get(path)
        if cached and cached.mtime_ns == stat.st_mtime_ns and cached.size == stat.st_size:
            return [dict(row) for row in cached.rows]

    rows = _read_csv(path)
    entry = _CsvCacheEntry(
        mtime_ns=stat.st_mtime_ns,
        size=stat.st_size,
        rows=tuple(rows),
    )
    with _cache_lock:
        _csv_cache[path] = entry
    return [dict(row) for row in rows]


def _read_csv(path: Path) -> list[dict[str, str]]:
    for encoding in ("utf-8-sig", "utf-8", "cp1256", "latin-1"):
        try:
            with path.open("r", newline="", encoding=encoding) as f:
                reader = csv.DictReader(f)
                if not reader.fieldnames:
                    return []
                rows: list[dict[str, str]] = []
                for raw in reader:
                    row: dict[str, str] = {}
                    for key, value in (raw or {}).items():
                        normalized = _normalize_key(key)
                        if not normalized:
                            continue
                        row[normalized] = _clean_cell(value)
                    if any(row.values()):
                        rows.append(row)
                return rows
        except UnicodeDecodeError:
            continue
        except (csv.Error, OSError):
            return []
    return []


def _read_upload_dataframe(path: Path) -> pd.DataFrame:
    suffix = path.suffix.lower()
    if suffix == ".csv":
        for encoding in ("utf-8-sig", "utf-8", "cp1256", "latin-1"):
            try:
                return pd.read_csv(path, encoding=encoding)
            except UnicodeDecodeError:
                continue
        raise ValueError("Could not decode the QMO CSV with any known encoding.")
    if suffix in {".xlsx", ".xls"}:
        return pd.read_excel(path)
    raise ValueError("Please upload a QMO .csv, .xlsx, or .xls file.")


def _validate_lanes_rows(rows: list[dict[str, str]]) -> None:
    if not rows:
        raise ValueError("QMO lanes file has no readable rows.")

    has_port = any(_row_port_cd(row) is not None or _pick_text([row], PORT_NAME_KEYS) for row in rows)
    has_date = any(_row_date(row) is not None for row in rows)
    has_stage = any(_pick_text([row], STAGE_KEYS) for row in rows)
    has_lane_signal = any(
        _first_number([row], NEEDED_LANES_KEYS + CURRENT_LANES_KEYS) is not None
        for row in rows
    )
    has_employee_signal = any(
        _first_number([row], NEEDED_EMPLOYEE_KEYS + CURRENT_EMPLOYEE_KEYS) is not None
        for row in rows
    )

    missing: list[str] = []
    if not has_port:
        missing.append("Port Name or PORT_CD")
    if not has_date:
        missing.append("date")
    if not has_stage:
        missing.append("Stage in correct order")
    if not has_lane_signal:
        missing.append("Number of Lanes")
    if not has_employee_signal:
        missing.append("employees_assigned")
    if missing:
        raise ValueError(f"QMO lanes file missing required signals: {', '.join(missing)}.")


def _row_shift_id(row: dict[str, str]) -> str:
    raw = _pick_text([row], SHIFT_ID_KEYS)
    raw_key = _normalize_label(raw).lower()
    raw_num = _to_int(raw)
    if raw_num in (1, 2, 3):
        return str(raw_num)
    first_tokens = (
        "shift 1",
        "shift_1",
        "first",
        "morning",
        "\u0635\u0628\u0627\u062d",
        "\u0627\u0644\u0623\u0648\u0644\u0649",
        "\u0627\u0648\u0644\u0649",
        "1",
    )
    second_tokens = (
        "shift 2",
        "shift_2",
        "second",
        "evening",
        "\u0645\u0633\u0627\u0621",
        "\u0627\u0644\u062b\u0627\u0646\u064a\u0629",
        "2",
    )
    third_tokens = (
        "shift 3",
        "shift_3",
        "third",
        "night",
        "\u0644\u064a\u0644",
        "\u0627\u0644\u062b\u0627\u0644\u062b\u0629",
        "3",
    )
    if any(token in raw_key for token in first_tokens):
        return "1"
    if any(token in raw_key for token in second_tokens):
        return "2"
    if any(token in raw_key for token in third_tokens):
        return "3"

    hour = _row_hour(row)
    if hour is None:
        return "1"
    if 7 <= hour < 15:
        return "1"
    if 15 <= hour < 23:
        return "2"
    return "3"


def _direction_labels(value: str) -> tuple[str, str]:
    text = _normalize_label(value)
    key = text.lower()
    departure_tokens = (
        "depart",
        "outbound",
        "out",
        "export",
        "\u0645\u063a\u0627\u062f\u0631\u0629",
        "\u062e\u0631\u0648\u062c",
        "\u062a\u0635\u062f\u064a\u0631",
        "\u0635\u0627\u062f\u0631",
    )
    arrival_tokens = (
        "arrival",
        "inbound",
        "in",
        "import",
        "\u0642\u062f\u0648\u0645",
        "\u062f\u062e\u0648\u0644",
        "\u0627\u0633\u062a\u064a\u0631\u0627\u062f",
        "\u0648\u0627\u0631\u062f",
    )
    if any(token in key for token in departure_tokens):
        return "Departure", "\u0645\u063a\u0627\u062f\u0631\u0629"
    if any(token in key for token in arrival_tokens):
        return "Arrival", "\u0642\u062f\u0648\u0645"
    return text or "-", text or "-"


def _direction_sort(value: str) -> int:
    key = value.lower()
    if key == "arrival":
        return 0
    if key == "departure":
        return 1
    return 2


def _is_resource_suppressed_procedure(value: object) -> bool:
    key = _normalize_label(value).lower()
    suppressed_tokens = (
        "passport",
        "passports",
        "jawazat",
        "جواز",
        "الجواز",
        "insurance",
        "تأمين",
        "التأمين",
    )
    return any(token in key for token in suppressed_tokens)


def _filter_rows(
    rows: list[dict[str, str]],
    port_cd: int,
    target_date: str,
    *,
    keep_undated: bool = False,
) -> list[dict[str, str]]:
    if not rows:
        return []

    port_rows = [row for row in rows if _row_matches_port(row, port_cd)]
    if not port_rows:
        return []

    has_any_date = any(_row_date(row) is not None for row in port_rows)
    if not has_any_date:
        return port_rows if keep_undated else []

    selected_date = _nearest_available_date(port_rows, target_date) or target_date
    filtered: list[dict[str, str]] = []
    for row in port_rows:
        row_date = _row_date(row)
        if row_date == selected_date or (keep_undated and row_date is None):
            filtered.append(row)
    return filtered


def _normalize_key(key: object) -> str:
    if key is None:
        return ""
    text = str(key).strip().replace("\ufeff", "")
    text = _CAMEL_RE.sub("_", text)
    return _NON_KEY_RE.sub("_", text).strip("_").upper()


def _clean_cell(value: object) -> str:
    if value is None:
        return ""
    text = str(value).strip()
    if text.lower() in {"nan", "none", "null", "nat"}:
        return ""
    return text


def _clean_optional_text(value: object) -> str | None:
    text = _normalize_label(_clean_cell(value))
    return text or None


def _normalize_label(value: object) -> str:
    text = _clean_cell(value)
    return re.sub(r"\s+", " ", text).strip()


def _to_float(value: object) -> float | None:
    if isinstance(value, bool):
        return None
    if isinstance(value, (int, float)):
        num = float(value)
        return num if math.isfinite(num) else None

    text = _clean_cell(value).translate(_ARABIC_DIGITS)
    if not text:
        return None
    is_negative = text.startswith("(") and text.endswith(")")
    text = text.strip("()").replace(",", "").replace("%", "")
    match = _NUMBER_RE.search(text)
    if not match:
        return None
    try:
        num = float(match.group(0))
    except ValueError:
        return None
    if is_negative:
        num = -num
    return num if math.isfinite(num) else None


def _to_int(value: object) -> int | None:
    num = _to_float(value)
    if num is None:
        return None
    return int(round(num))


def _to_percent(value: object) -> float | None:
    num = _to_float(value)
    if num is None:
        return None
    if 0 <= num <= 1:
        num *= 100
    return num


def _row_port_cd(row: dict[str, str]) -> int | None:
    for key in PORT_CODE_KEYS:
        value = _to_int(row.get(key))
        if value is not None:
            return value
    return None


def _name_key(value: object) -> str:
    text = _clean_cell(value)
    text = re.sub(r"\bAL\b", "", text.upper())
    return _NON_KEY_RE.sub("", text)


def _row_matches_port(row: dict[str, str], port_cd: int) -> bool:
    explicit_code = _row_port_cd(row)
    if explicit_code is not None:
        return explicit_code == port_cd

    row_name = _pick_text([row], PORT_NAME_KEYS)
    if not row_name:
        return False
    row_key = _name_key(row_name)
    aliases = PORT_NAME_ALIASES.get(port_cd, ())
    return any(row_key == _name_key(alias) or row_key.endswith(_name_key(alias)) for alias in aliases)


def _nearest_available_date(rows: list[dict[str, str]], target_date: str) -> str | None:
    dates = sorted({date for row in rows if (date := _row_date(row)) is not None})
    if not dates:
        return None
    if target_date in dates:
        return target_date
    past_dates = [date for date in dates if date <= target_date]
    if past_dates:
        return past_dates[-1]
    return dates[0]


def _parse_date(value: object) -> str | None:
    text = _clean_cell(value).translate(_ARABIC_DIGITS)
    if not text:
        return None

    if re.fullmatch(r"\d{5}(?:\.\d+)?", text):
        serial = _to_float(text)
        if serial is not None and serial > 20000:
            return (datetime(1899, 12, 30) + timedelta(days=int(serial))).date().isoformat()

    iso = text.replace("Z", "+00:00")
    try:
        return datetime.fromisoformat(iso).date().isoformat()
    except ValueError:
        pass

    for fmt in ("%Y-%m-%d", "%Y/%m/%d", "%d/%m/%Y", "%m/%d/%Y", "%d-%m-%Y", "%m-%d-%Y", "%Y%m%d"):
        try:
            return datetime.strptime(text[:10] if fmt != "%Y%m%d" else text[:8], fmt).date().isoformat()
        except ValueError:
            continue
    return None


def _row_date(row: dict[str, str]) -> str | None:
    for key in DATE_KEYS:
        value = _parse_date(row.get(key))
        if value is not None:
            return value
    return None


def _is_weekend(date_value: str) -> bool:
    parsed = _parse_date(date_value)
    if parsed is None:
        return False
    return datetime.strptime(parsed, "%Y-%m-%d").weekday() in (4, 5)


def _pick_text(rows: list[dict[str, str]], keys: tuple[str, ...]) -> str | None:
    for row in rows:
        for key in keys:
            value = _normalize_label(row.get(key))
            if value:
                return value
    return None


def _first_number(
    rows: list[dict[str, str]],
    keys: tuple[str, ...],
    *,
    percent: bool = False,
) -> float | None:
    for row in rows:
        for key in keys:
            value = _to_percent(row.get(key)) if percent else _to_float(row.get(key))
            if value is not None:
                return value
    return None


def _first_int(rows: list[dict[str, str]], keys: tuple[str, ...]) -> int | None:
    value = _first_number(rows, keys)
    return int(round(value)) if value is not None else None


def _max_int(rows: list[dict[str, str]], keys: tuple[str, ...]) -> int | None:
    value = _max_number(rows, keys)
    return int(round(value)) if value is not None else None


def _max_number(
    rows: list[dict[str, str]],
    keys: tuple[str, ...],
    *,
    percent: bool = False,
) -> float | None:
    values: list[float] = []
    for row in rows:
        value = _first_number([row], keys, percent=percent)
        if value is not None:
            values.append(value)
    return max(values) if values else None


def _round(value: float | int | None, digits: int = 1) -> float | None:
    if value is None:
        return None
    num = float(value)
    if not math.isfinite(num):
        return None
    return round(num, digits)


def _row_hour(row: dict[str, str]) -> int | None:
    hour = _first_int([row], HOUR_KEYS)
    if hour is None:
        return None
    if 0 <= hour <= 23:
        return hour
    return None


def _rows_for_hour(rows: list[dict[str, str]], hour: int | None) -> list[dict[str, str]]:
    if hour is None:
        return rows
    matched = [row for row in rows if _row_hour(row) == hour]
    return matched or rows


def _select_peak_row(rows: list[dict[str, str]]) -> dict[str, str] | None:
    if not rows:
        return None
    return max(rows, key=_peak_score)


def _peak_score(row: dict[str, str]) -> tuple[float, float, float, float]:
    extra_lanes = _first_number([row], EXTRA_LANES_KEYS) or 0.0
    util = _row_utilization(row) or 0.0
    wait = _first_number([row], WAIT_P90_KEYS) or 0.0
    demand = _first_number([row], DEMAND_KEYS) or 0.0
    return (extra_lanes, util, wait, demand)


def _row_utilization(row: dict[str, str]) -> float | None:
    explicit = _first_number([row], UTILIZATION_KEYS, percent=True)
    if explicit is not None:
        return explicit

    demand = _first_number([row], DEMAND_KEYS)
    capacity = _first_number([row], CAPACITY_KEYS)
    if capacity is None:
        lanes = _first_number([row], CURRENT_LANES_KEYS)
        per_lane = _first_number([row], CAPACITY_PER_LANE_KEYS)
        if lanes is not None and per_lane is not None:
            capacity = lanes * per_lane
    return compute_utilization(demand, capacity)


def _derive_utilization(rows: list[dict[str, str]], target_date: str) -> float | None:
    values = [_row_utilization(row) for row in rows]
    cleaned = clean_outliers(values)
    if cleaned:
        return max(cleaned)

    demand = capacity_baseline(rows, target_date, DEMAND_KEYS)
    capacity = capacity_baseline(rows, target_date, CAPACITY_KEYS)
    return compute_utilization(demand, capacity)


def _group_id(row: dict[str, str]) -> tuple[str, ...]:
    parts = [
        _pick_text([row], STAGE_KEYS) or "",
        _pick_text([row], LANE_TYPE_KEYS) or "",
        _pick_text([row], DIRECTION_KEYS) or "",
        _pick_text([row], SHIFT_ID_KEYS) or "",
        str(_row_hour(row) or ""),
    ]
    if any(parts):
        return tuple(parts)
    return ("__all__",)


def _sum_group_max(rows: list[dict[str, str]], keys: tuple[str, ...]) -> int | None:
    groups: dict[tuple[str, ...], float] = {}
    for row in rows:
        value = _first_number([row], keys)
        if value is None:
            continue
        group_id = _group_id(row)
        groups[group_id] = max(groups.get(group_id, value), value)
    if not groups:
        return None
    return int(round(sum(groups.values())))


def _sum_shift_employees(rows: list[dict[str, str]]) -> int | None:
    total = _sum_group_max(rows, CURRENT_EMPLOYEE_KEYS)
    if total is not None:
        return total
    return _sum_group_max(rows, ("TOTAL_EMPLOYEES", "EMPLOYEES", "STAFF_COUNT"))


def _fill_gap(
    current: int | None,
    needed: int | None,
    extra: int | None,
) -> tuple[int | None, int | None, int | None]:
    if extra is None and current is not None and needed is not None:
        extra = max(0, needed - current)
    if needed is None and current is not None and extra is not None:
        needed = current + max(0, extra)
    if current is None and needed is not None and extra is not None:
        current = max(0, needed - max(0, extra))
    return current, needed, extra


def _compute_readiness(
    *,
    utilization_pct: float | None,
    wait_p90_min: float | None,
    extra_lanes: int | None,
    extra_employees: int | None,
) -> float | None:
    signals = [utilization_pct, wait_p90_min, extra_lanes, extra_employees]
    if all(value is None for value in signals):
        return None

    score = 100.0
    if utilization_pct is not None:
        score -= max(0.0, utilization_pct - 70.0) * 0.9
    if wait_p90_min is not None:
        score -= min(35.0, wait_p90_min * 0.6)
    if extra_lanes is not None:
        score -= max(0, extra_lanes) * 7.0
    if extra_employees is not None:
        score -= max(0, extra_employees) * 1.5
    return max(0.0, min(100.0, score))


def _risk_level(
    text: str | None = None,
    *,
    readiness_score: float | None = None,
    utilization_pct: float | None = None,
    wait_p90_min: float | None = None,
    extra_lanes: int | None = None,
    extra_employees: int | None = None,
) -> str:
    normalized = _normalize_label(text).lower().replace("_", " ")
    high_tokens = {"critical", "severe", "high", "red", "r", "danger"}
    medium_tokens = {"medium", "moderate", "amber", "yellow", "orange", "m"}
    low_tokens = {"low", "green", "normal", "ok", "healthy", "l"}
    if normalized in high_tokens:
        return "high"
    if normalized in medium_tokens:
        return "medium"
    if normalized in low_tokens:
        return "low"

    if (
        (readiness_score is not None and readiness_score < 50)
        or (utilization_pct is not None and utilization_pct >= 90)
        or (wait_p90_min is not None and wait_p90_min >= 45)
        or (extra_lanes is not None and extra_lanes >= 3)
        or (extra_employees is not None and extra_employees >= 10)
    ):
        return "high"
    if (
        (readiness_score is not None and readiness_score < 75)
        or (utilization_pct is not None and utilization_pct >= 75)
        or (wait_p90_min is not None and wait_p90_min >= 20)
        or (extra_lanes is not None and extra_lanes > 0)
        or (extra_employees is not None and extra_employees > 0)
    ):
        return "medium"
    if any(v is not None for v in (readiness_score, utilization_pct, wait_p90_min, extra_lanes, extra_employees)):
        return "low"
    return "unknown"


def _max_risk(levels: Iterable[str | None]) -> str:
    order = {"unknown": 0, "low": 1, "medium": 2, "high": 3}
    best = "unknown"
    for level in levels:
        normalized = _risk_level(level) if level else "unknown"
        if order[normalized] > order[best]:
            best = normalized
    return best


def _status_color(text: str | None, utilization: float | None, load: float | None) -> str:
    risk = _risk_level(text, utilization_pct=utilization or load)
    if risk == "high":
        return "red"
    if risk == "medium":
        return "amber"
    return "green"


def _port_name(rows: list[dict[str, str]], port_cd: int) -> str:
    return _pick_text(rows, PORT_NAME_KEYS) or str(port_cd)


def _empty_board(port_cd: int, freshness: dict[str, str | None]) -> dict:
    return {
        "portName": str(port_cd),
        "sourceFreshness": freshness,
        "hasQmoData": False,
        "readinessScore": None,
        "riskLevel": "unknown",
        "peakHour": None,
        "peakLaneType": None,
        "peakDirection": None,
        "bottleneckStage": None,
        "bottleneckType": None,
        "currentLanes": None,
        "neededLanes": None,
        "extraLanes": None,
        "currentEmployees": None,
        "neededEmployees": None,
        "extraEmployees": None,
        "utilizationPct": None,
        "waitP90Min": None,
        "pctWithWait": None,
        "shiftSummary": [],
        "stagePipeline": [],
        "topRecommendations": [],
    }


def _build_shift_summary(rows: list[dict[str, str]]) -> list[dict]:
    out: list[dict] = []
    for index, row in enumerate(sorted(rows, key=lambda r: _pick_text([r], SHIFT_START_KEYS) or "")):
        shift_id = _pick_text([row], SHIFT_ID_KEYS) or f"shift-{index + 1}"
        name = _pick_text([row], SHIFT_NAME_KEYS) or shift_id
        name_en = _pick_text([row], SHIFT_NAME_EN_KEYS) or name
        total_employees = _first_int([row], CURRENT_EMPLOYEE_KEYS)
        active_lanes = _first_int([row], CURRENT_LANES_KEYS)
        utilization = _first_number([row], UTILIZATION_KEYS, percent=True)
        load = _first_number([row], ("OPERATIONAL_LOAD", "LOAD_PCT", "LOAD"), percent=True)
        out.append(
            {
                "shiftId": str(shift_id),
                "shiftName": name,
                "shiftNameEn": name_en,
                "startTime": _pick_text([row], SHIFT_START_KEYS),
                "endTime": _pick_text([row], SHIFT_END_KEYS),
                "totalEmployees": total_employees,
                "activeLanes": active_lanes,
                "checkpointAllocation": _first_int([row], CHECKPOINT_KEYS),
                "xrayAllocation": _first_int([row], XRAY_KEYS),
                "utilizationPercent": _round(utilization),
                "operationalLoad": _round(load if load is not None else utilization),
                "statusColor": _status_color(_pick_text([row], RISK_KEYS), utilization, load),
            }
        )
    return out


def _build_stage_pipeline(
    daily_rows: list[dict[str, str]],
    wait_rows: list[dict[str, str]],
    lane_rows: list[dict[str, str]],
) -> list[dict]:
    grouped: dict[str, list[dict[str, str]]] = {}
    for row in daily_rows + wait_rows + lane_rows:
        stage = _pick_text([row], STAGE_KEYS) or "Overall"
        grouped.setdefault(stage, []).append(row)

    out: list[dict] = []
    for stage, rows in grouped.items():
        current_lanes, needed_lanes, extra_lanes = _fill_gap(
            _sum_group_max(rows, CURRENT_LANES_KEYS),
            _sum_group_max(rows, NEEDED_LANES_KEYS),
            _sum_group_max(rows, EXTRA_LANES_KEYS),
        )
        current_employees, needed_employees, extra_employees = _fill_gap(
            _sum_group_max(rows, CURRENT_EMPLOYEE_KEYS),
            _sum_group_max(rows, NEEDED_EMPLOYEE_KEYS),
            _sum_group_max(rows, EXTRA_EMPLOYEE_KEYS),
        )
        utilization_values = [_row_utilization(row) for row in rows]
        utilization_values = clean_outliers(utilization_values)
        out.append(
            {
                "stageName": stage,
                "bottleneckType": _pick_text(rows, BOTTLENECK_TYPE_KEYS),
                "currentLanes": current_lanes,
                "neededLanes": needed_lanes,
                "extraLanes": extra_lanes,
                "currentEmployees": current_employees,
                "neededEmployees": needed_employees,
                "extraEmployees": extra_employees,
                "utilizationPct": _round(max(utilization_values) if utilization_values else None),
                "waitP90Min": _round(_max_number(rows, WAIT_P90_KEYS)),
                "pctWithWait": _round(_max_number(rows, PCT_WITH_WAIT_KEYS, percent=True)),
            }
        )

    return sorted(out, key=_stage_sort_key, reverse=True)


def _stage_sort_key(item: dict) -> tuple[float, float, float]:
    return (
        float(item.get("extraLanes") or 0),
        float(item.get("utilizationPct") or 0),
        float(item.get("waitP90Min") or 0),
    )


def _build_recommendations(rows: list[dict[str, str]], limit: int = 5) -> list[dict]:
    out: list[dict] = []
    for row in rows:
        title = _pick_text([row], RECOMMENDATION_TITLE_KEYS)
        action = _pick_text([row], RECOMMENDATION_ACTION_KEYS)
        extra_lanes = _first_int([row], EXTRA_LANES_KEYS)
        extra_employees = _first_int([row], EXTRA_EMPLOYEE_KEYS)
        if not title and action:
            title = action
        if not title and extra_lanes:
            title = f"Add {extra_lanes} lane{'s' if extra_lanes != 1 else ''}"
        if not title and extra_employees:
            title = f"Add {extra_employees} employee{'s' if extra_employees != 1 else ''}"
        if not title:
            continue

        priority = _pick_text([row], PRIORITY_KEYS)
        risk = _risk_level(
            priority,
            extra_lanes=extra_lanes,
            extra_employees=extra_employees,
            utilization_pct=_first_number([row], UTILIZATION_KEYS, percent=True),
            wait_p90_min=_first_number([row], WAIT_P90_KEYS),
        )
        out.append(
            {
                "title": title,
                "action": action,
                "priority": priority,
                "riskLevel": risk,
                "stage": _pick_text([row], STAGE_KEYS),
                "laneType": _pick_text([row], LANE_TYPE_KEYS),
                "direction": _pick_text([row], DIRECTION_KEYS),
                "shift": _pick_text([row], SHIFT_NAME_KEYS) or _pick_text([row], SHIFT_ID_KEYS),
                "reason": _pick_text([row], REASON_KEYS),
                "impact": _pick_text([row], IMPACT_KEYS),
                "extraLanes": extra_lanes,
                "extraEmployees": extra_employees,
            }
        )

    return sorted(out, key=_recommendation_sort_key, reverse=True)[:limit]


def _recommendation_sort_key(item: dict) -> tuple[int, int, int, int]:
    risk_order = {"unknown": 0, "low": 1, "medium": 2, "high": 3}
    priority = _normalize_label(item.get("priority")).lower()
    priority_order = {
        "low": 1,
        "medium": 2,
        "moderate": 2,
        "amber": 2,
        "high": 3,
        "critical": 4,
        "urgent": 4,
    }
    return (
        risk_order.get(item.get("riskLevel"), 0),
        priority_order.get(priority, 0),
        int(item.get("extraLanes") or 0),
        int(item.get("extraEmployees") or 0),
    )
