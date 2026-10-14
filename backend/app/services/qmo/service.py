"""Rased-facing service wrapper for the ZATCA/QMO calculation engine."""
from __future__ import annotations

import os
import math
import json
import shutil
from datetime import date, timedelta
from pathlib import Path
from typing import Any

import pandas as pd
from sqlalchemy import func
from sqlalchemy.orm import Session

from ...config import DATABASE_PATH, DATA_DIR
from .. import data_store
from .. import peak_hours
from . import qmo_real_config as qmo
from .engine import create_scenario_from_baseline, run_qmo
from .models import (
    Employee,
    PortConfig,
    QMODailyMetrics,
    QMOLanes,
    QMORosterAssignment,
    QMORosterPortSettings,
    QMORosterRule,
    QMOShiftSummary,
    Scenario,
    create_all_tables,
    get_engine,
    get_session_factory,
)
from . import roster as roster_engine

MODULE_DIR = Path(__file__).resolve().parent
DEFAULT_CONFIG_PATH = MODULE_DIR / "config" / "config.json"
SEED_DB_PATH = Path(os.getenv("QMO_SEED_DB_PATH", str(MODULE_DIR / "qmo.db")))
DB_PATH = DATABASE_PATH
CONFIG_PATH = Path(os.getenv("QMO_CONFIG_PATH", str(DEFAULT_CONFIG_PATH)))

_engine = None
_SessionLocal = None


def init_qmo() -> None:
    """Initialize the local QMO SQLite database and load business config."""
    global _engine, _SessionLocal
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    refresh_from_seed = os.getenv("QMO_REFRESH_DB_FROM_SEED", "0") == "1"
    legacy_db = DATA_DIR / "qmo.db"
    if not DB_PATH.exists() and legacy_db.exists() and legacy_db != DB_PATH:
        shutil.copy2(legacy_db, DB_PATH)
    elif SEED_DB_PATH.exists() and (refresh_from_seed or not DB_PATH.exists()):
        shutil.copy2(SEED_DB_PATH, DB_PATH)
    _engine = get_engine(str(DB_PATH))
    create_all_tables(_engine)
    # Remove the obsolete second volume store. `volume_forecasts` is the only
    # source used by QMO, Map, and roster peak calculations.
    with _engine.begin() as connection:
        connection.exec_driver_sql("DROP TABLE IF EXISTS volume_predictions")
    _SessionLocal = get_session_factory(_engine)
    qmo.load_config(str(CONFIG_PATH))


def ensure_qmo_ready() -> None:
    if _SessionLocal is None:
        init_qmo()


def get_session() -> Session:
    ensure_qmo_ready()
    return _SessionLocal()


def get_scenario(session: Session, scenario_id: int) -> Scenario:
    scenario = session.query(Scenario).filter(Scenario.id == scenario_id).first()
    if scenario is None:
        raise ValueError(f"Scenario {scenario_id} not found")
    return scenario


def get_or_create_baseline(session: Session) -> Scenario:
    baseline = session.query(Scenario).filter(Scenario.is_baseline == True).first()
    if baseline is None:
        baseline = Scenario(is_baseline=True)
        session.add(baseline)
        session.commit()
        session.refresh(baseline)
    return baseline


def port_name_for_code(port_cd: int | None) -> str | None:
    if port_cd is None:
        return None
    qmo.load_config(str(CONFIG_PATH))
    return qmo.PORT_CODE_MAP.get(int(port_cd))


def port_code_for_name(port_name: str | None) -> int | None:
    if not port_name:
        return None
    qmo.load_config(str(CONFIG_PATH))
    return qmo.PORT_NAME_TO_CODE.get(port_name)


def _clear_results(session: Session, scenario_id: int | None = None, port_name: str | None = None) -> int:
    deleted = 0
    for model in [QMOLanes, QMODailyMetrics, QMOShiftSummary]:
        query = session.query(model)
        if scenario_id is not None:
            query = query.filter(model.scenario_id == scenario_id)
        if port_name:
            query = query.filter(model.port_name == port_name)
        deleted += query.delete(synchronize_session=False)
    return deleted


def invalidate_forecast_dependents() -> dict[str, int]:
    """Invalidate every result derived from the canonical Map forecast."""
    session = get_session()
    try:
        results = _clear_results(session)
        assignments = session.query(QMORosterAssignment).delete(synchronize_session=False)
        session.commit()
        return {"qmo_results": results, "roster_assignments": assignments}
    finally:
        session.close()


def _clean_text(value: Any) -> str | None:
    if value is None:
        return None
    text = str(value).strip()
    if not text or text.lower() == "nan":
        return None
    return text


def _scenario_dict(session: Session, scenario: Scenario) -> dict[str, Any]:
    return {
        "id": scenario.id,
        "is_baseline": scenario.is_baseline,
        "owner_user_id": scenario.owner_user_id,
        "port_cd": scenario.port_cd,
        "created_at": scenario.created_at.isoformat() if scenario.created_at else None,
        "has_results": session.query(QMOLanes).filter(QMOLanes.scenario_id == scenario.id).first() is not None,
    }


def scenario_metadata(scenario_id: int) -> dict[str, Any]:
    session = get_session()
    try:
        return _scenario_dict(session, get_scenario(session, scenario_id))
    finally:
        session.close()


def list_scenarios(owner_user_id: str | None = None) -> list[dict[str, Any]]:
    session = get_session()
    try:
        query = session.query(Scenario)
        if owner_user_id is not None:
            query = query.filter(
                Scenario.is_baseline == False,
                Scenario.owner_user_id == owner_user_id,
            )
        return [_scenario_dict(session, row) for row in query.order_by(Scenario.id).all()]
    finally:
        session.close()


def create_scenario(*, owner_user_id: str, port_cd: int, port_name: str) -> dict[str, Any]:
    session = get_session()
    try:
        scenario = create_scenario_from_baseline(
            session,
            owner_user_id=owner_user_id,
            port_cd=port_cd,
            port_name=port_name,
        )
        return _scenario_dict(session, scenario)
    finally:
        session.close()


def list_port_config(scenario_id: int, port_name: str | None = None) -> list[dict[str, Any]]:
    session = get_session()
    try:
        get_scenario(session, scenario_id)
        query = session.query(PortConfig).filter(PortConfig.scenario_id == scenario_id)
        if port_name:
            query = query.filter(PortConfig.port_name == port_name)
        rows = query.order_by(
            PortConfig.port_name,
            PortConfig.lane_type,
            PortConfig.direction,
            PortConfig.type_track,
            PortConfig.stage,
        ).all()
        return [
            {
                "id": r.id,
                "portName": r.port_name,
                "laneType": r.lane_type,
                "direction": r.direction,
                "typeTrack": r.type_track,
                "stage": r.stage,
                "stagePct": r.stage_pct,
                "numLanes": r.num_lanes,
                "processTimeSec": r.process_time_sec,
                "maxWaitMin": r.max_wait_min,
                "lanesPerEmployee": r.lanes_per_employee,
                "employeeRole": _clean_text(r.employee_role),
            }
            for r in rows
        ]
    finally:
        session.close()


def update_port_config(
    scenario_id: int,
    config_id: int,
    values: dict[str, Any],
    *,
    allowed_port_name: str | None = None,
) -> dict[str, Any]:
    allowed = {
        "stage_pct": "stage_pct",
        "num_lanes": "num_lanes",
        "process_time_sec": "process_time_sec",
        "max_wait_min": "max_wait_min",
        "lanes_per_employee": "lanes_per_employee",
        "employee_role": "employee_role",
    }
    session = get_session()
    try:
        scenario = get_scenario(session, scenario_id)
        if scenario.is_baseline:
            raise ValueError(
                "Baseline port configuration is read-only -- upload a file "
                "(POST /upload/qmo-resources) to change it"
            )
        row = session.query(PortConfig).filter(
            PortConfig.scenario_id == scenario_id,
            PortConfig.id == config_id,
        ).first()
        if row is None:
            raise ValueError(f"Port config row {config_id} not found for baseline {scenario_id}")
        if allowed_port_name and row.port_name != allowed_port_name:
            raise PermissionError("QMO row is outside the account port scope")
        for key, attr in allowed.items():
            if key in values and values[key] is not None:
                value = values[key]
                if attr == "employee_role":
                    value = _clean_text(value)
                else:
                    try:
                        value = float(value)
                    except (TypeError, ValueError) as exc:
                        raise ValueError(f"{key} must be numeric") from exc
                    if value < 0:
                        raise ValueError(f"{key} cannot be negative")
                    if attr == "num_lanes":
                        value = int(value)
                setattr(row, attr, value)
        cleared = _clear_results(session, scenario_id=scenario_id, port_name=row.port_name)
        session.commit()
        return {"id": row.id, "scenario_id": scenario_id, "port_name": row.port_name, "cleared_results": cleared}
    finally:
        session.close()


def list_employees(scenario_id: int, port_name: str | None = None) -> list[dict[str, Any]]:
    session = get_session()
    try:
        get_scenario(session, scenario_id)
        query = session.query(Employee).filter(Employee.scenario_id == scenario_id)
        if port_name:
            query = query.filter(Employee.port_name == port_name)
        rows = query.order_by(Employee.port_name, Employee.employee_role).all()
        return [
            {
                "id": r.id,
                "portName": r.port_name,
                "employeeRole": r.employee_role,
                "laneType": r.lane_type,
                "totalEmployees": r.total_employees,
                "productivityPerHour": r.productivity_per_hour,
                "shift1": r.shift_1,
                "shift2": r.shift_2,
                "shift3": r.shift_3,
            }
            for r in rows
        ]
    finally:
        session.close()


def update_employee(
    scenario_id: int,
    employee_id: int,
    values: dict[str, Any],
    *,
    allowed_port_name: str | None = None,
) -> dict[str, Any]:
    allowed = {
        "shift_1": "shift_1",
        "shift_2": "shift_2",
        "shift_3": "shift_3",
    }
    session = get_session()
    try:
        scenario = get_scenario(session, scenario_id)
        if scenario.is_baseline:
            raise ValueError(
                "Use the roster employee editor or upload a file to update baseline data "
                "(POST /upload/qmo-resources) to change it. What-if scenarios "
                "remain freely editable."
            )
        row = session.query(Employee).filter(
            Employee.scenario_id == scenario_id,
            Employee.id == employee_id,
        ).first()
        if row is None:
            raise ValueError(f"Employee row {employee_id} not found for scenario {scenario_id}")
        if allowed_port_name and row.port_name != allowed_port_name:
            raise PermissionError("QMO row is outside the account port scope")
        for key, attr in allowed.items():
            if key in values and values[key] is not None:
                try:
                    value = int(values[key])
                except (TypeError, ValueError) as exc:
                    raise ValueError(f"{key} must be an integer") from exc
                if value < 0 or value > 10000:
                    raise ValueError(f"{key} must be between 0 and 10000")
                setattr(row, attr, value)
        cleared = _clear_results(session, scenario_id=scenario_id, port_name=row.port_name)
        session.commit()
        return {"id": row.id, "scenario_id": scenario_id, "port_name": row.port_name, "cleared_results": cleared}
    finally:
        session.close()


# ---------------------------------------------------------------------------
# Shift roster
# ---------------------------------------------------------------------------
def _shift_hours() -> dict[str, dict[str, int]]:
    """Shift start/end hours, resolved from qmo_real_config's config.json --
    the single source of truth for D/S/N boundaries across QMO."""
    qmo.load_config(str(CONFIG_PATH))
    return {str(idx): {"start": start, "end": end} for idx, (start, end, _name) in enumerate(qmo.SHIFTS, start=1)}


def _shift_number_for_name(shift_name: str) -> int | None:
    for idx, (_start, _end, name) in enumerate(qmo.SHIFTS, start=1):
        if name == shift_name:
            return idx
    return None


def _compute_peak_shift_from_volume(session: Session, port_name: str, lane_type: str) -> int | None:
    """Determine the busiest shift for a (port, lane_type) using the shared
    peak-hour definition (app.services.peak_hours). No scenario/calculate
    dependency, and -- per feedback that a separate QMO-only sync shouldn't
    be required just to pick a peak shift -- no separate QMO sync/upload
    step either: this reads live from `data_store` (the same in-memory
    forecast the dashboard's upcoming-peaks widget reads), which is
    populated the moment someone uploads the main prediction file.

    The QMO upload populates the canonical volume table exposed by
    `data_store`; there is no secondary QMO snapshot. Aggregates every hour
    across all dates on file using daily means so the result reflects the
    port's typical pattern, since a roster rule's peak_shift is a fixed
    choice for the whole rotation. Returns None (caller falls back to a
    simple default) when neither source has data for this port/lane_type."""
    hourly_totals = _hourly_totals_for(session, port_name, lane_type)
    if not hourly_totals:
        return None
    best_shift_name = peak_hours.busiest_window(hourly_totals, qmo.SHIFTS, **peak_hours.configured_peak_options())
    if best_shift_name is None:
        return None
    return _shift_number_for_name(best_shift_name)


def _hourly_totals_for(session: Session, port_name: str, lane_type: str) -> dict[int, float]:
    """Typical hourly traffic (mean across observed dates) for a
    (port, lane_type) from the canonical volume table. Shared by peak-shift
    detection and the surplus-count suggestion."""
    qmo.load_config(str(CONFIG_PATH))
    port_cd = qmo.PORT_NAME_TO_CODE.get(port_name)
    if port_cd is None:
        return {}
    group_ids = [gid for gid, type_ in qmo.GROUP_TYPE_MAP.items() if type_ == lane_type]
    if not group_ids:
        return {}

    return data_store.get_hourly_totals_all_dates(port_cd, group_ids, average=True)


def _monthly_required_staff(
    port_name: str, lane_type: str, month: str, productivity_per_hour: float | None,
) -> dict[str, tuple[int, int, int]]:
    """Convert Rased hourly forecast into daily staffing requirements."""
    qmo.load_config(str(CONFIG_PATH))
    if productivity_per_hour is None or productivity_per_hour <= 0:
        raise ValueError(f"Productivity per Hour is required for {port_name} / {lane_type}")
    frame = data_store.get_forecast_dataframe()
    port_cd = qmo.PORT_NAME_TO_CODE.get(port_name)
    group_ids = [gid for gid, kind in qmo.GROUP_TYPE_MAP.items() if kind == lane_type]
    if frame.empty or port_cd is None or not group_ids:
        raise ValueError(f"No Rased forecast data for {port_name} in {month}")
    date_column = "DATE_STR" if "DATE_STR" in frame else "DATE"
    value_column = next((name for name in ("PREDICT_HOUR", "TOTAL_PREDICT", "PREDICTED", "PREDICT") if name in frame), None)
    if date_column not in frame or "PORT_CD" not in frame or "GROUP" not in frame or "HOUR" not in frame or value_column is None:
        raise ValueError("Rased forecast is missing the fields required for roster generation")
    selected = frame[(pd.to_numeric(frame["PORT_CD"], errors="coerce") == port_cd)
                     & (pd.to_numeric(frame["GROUP"], errors="coerce").isin(group_ids))].copy()
    selected["_date"] = pd.to_datetime(selected[date_column], errors="coerce").dt.strftime("%Y-%m-%d")
    selected = selected[selected["_date"].str.startswith(month, na=False)]
    if selected.empty:
        raise ValueError(f"No Rased forecast data for {port_name} in {month}")
    selected["_hour"] = pd.to_numeric(selected["HOUR"], errors="coerce")
    selected["_volume"] = pd.to_numeric(selected[value_column], errors="coerce").fillna(0)
    hourly = selected.groupby(["_date", "_hour"], as_index=False)["_volume"].sum()
    requirements: dict[str, tuple[int, int, int]] = {}
    for day, day_rows in hourly.groupby("_date"):
        by_hour = {int(hour): float(volume) for hour, volume in day_rows[["_hour", "_volume"]].itertuples(index=False, name=None)}
        values = []
        for start, end, _name in qmo.SHIFTS:
            peak = max((by_hour.get(hour, 0) for hour in roster_engine._hours_in_window(start, end)), default=0)
            values.append(math.ceil(peak / productivity_per_hour))
        requirements[str(day)] = tuple(values)
    available_days = sorted(requirements)
    first_month_day = roster_engine.days_in_month(month)[0]
    last_available = date.fromisoformat(available_days[-1])
    expected_days = {
        (first_month_day + timedelta(days=offset)).isoformat()
        for offset in range((last_available - first_month_day).days + 1)
    }
    missing = sorted(expected_days - requirements.keys())
    if missing:
        raise ValueError(f"Rased forecast for {port_name} in {month} has {len(missing)} missing day(s) before the last available date")
    return requirements


def _monthly_hourly_required_staff(
    port_name: str, lane_type: str, month: str, productivity_per_hour: float | None,
) -> dict[str, tuple[int, ...]]:
    """Return the 24 hourly staffing requirements used by overlap-v2."""
    if productivity_per_hour is None or productivity_per_hour <= 0:
        raise ValueError(f"Productivity per Hour is required for {port_name} / {lane_type}")
    qmo.load_config(str(CONFIG_PATH))
    frame = data_store.get_forecast_dataframe()
    port_cd = qmo.PORT_NAME_TO_CODE.get(port_name)
    group_ids = [gid for gid, kind in qmo.GROUP_TYPE_MAP.items() if kind == lane_type]
    date_column = "DATE_STR" if "DATE_STR" in frame else "DATE"
    value_column = next((name for name in ("PREDICT_HOUR", "TOTAL_PREDICT", "PREDICTED", "PREDICT") if name in frame), None)
    if frame.empty or port_cd is None or not group_ids or value_column is None:
        raise ValueError(f"No Rased forecast data for {port_name} in {month}")
    selected = frame[(pd.to_numeric(frame["PORT_CD"], errors="coerce") == port_cd)
                     & pd.to_numeric(frame["GROUP"], errors="coerce").isin(group_ids)].copy()
    selected["_date"] = pd.to_datetime(selected[date_column], errors="coerce").dt.strftime("%Y-%m-%d")
    selected = selected[selected["_date"].str.startswith(month, na=False)]
    selected["_hour"] = pd.to_numeric(selected["HOUR"], errors="coerce")
    selected["_volume"] = pd.to_numeric(selected[value_column], errors="coerce").fillna(0)
    hourly = selected.groupby(["_date", "_hour"], as_index=False)["_volume"].sum()
    return {
        str(day): tuple(math.ceil(by_hour.get(hour, 0) / productivity_per_hour) for hour in range(24))
        for day, rows in hourly.groupby("_date")
        for by_hour in [{int(h): float(v) for h, v in rows[["_hour", "_volume"]].itertuples(index=False, name=None)}]
    }


def _roster_rule_dict(r: QMORosterRule, shift_counts: tuple[int, int, int], employee=None) -> dict[str, Any]:
    shift_1, shift_2, shift_3 = shift_counts
    return {
        "id": r.id,
        "portName": r.port_name,
        "laneType": r.lane_type,
        "jobFamily": r.job_family,
        "shift1Min": shift_1,
        "shift2Min": shift_2,
        "shift3Min": shift_3,
        "totalEmployees": employee.total_employees if employee else None,
        "onLeaveMin": r.on_leave_min,
        "onLeaveMax": r.on_leave_max,
        "withoutLeaveCount": r.without_leave_count,
        "surplusCount": r.surplus_count,
        "productivityPerHour": employee.productivity_per_hour if employee else None,
        "peakShift": r.peak_shift,
        "notes": r.notes,
        "rotationPattern": r.rotation_pattern,
    }


def _employee_shift_counts(
    session: Session, baseline_id: int, port_name: str, lane_type: str, job_family: str,
) -> tuple[int, int, int]:
    """The roster's structural headcount -- always read fresh from the
    baseline scenario's Employee rows, never stored on QMORosterRule (see
    that model's docstring for why). Returns (0, 0, 0) if nothing has been
    uploaded yet for this (port, lane_type, job_family)."""
    row = session.query(Employee).filter(
        Employee.scenario_id == baseline_id,
        Employee.port_name == port_name,
        Employee.lane_type == lane_type,
        Employee.employee_role == job_family,
    ).first()
    if row is None:
        return (0, 0, 0)
    return (row.shift_1, row.shift_2, row.shift_3)


_ROSTER_RULE_INT_FIELDS = {
    "on_leave_min", "on_leave_max", "without_leave_count", "surplus_count",
}

_ROSTER_RULE_FLOAT_FIELDS = {"productivity_per_hour"}


def _derive_peak_shift(
    session: Session, port_name: str, lane_type: str, shift_1_min: int, shift_2_min: int, shift_3_min: int
) -> tuple[int, str]:
    """peak_shift is never client-editable -- always derived from real volume
    data (falling back to the largest minimum only when no volume data
    exists yet for this port/lane_type). Returns (peak_shift, source)."""
    volume_peak = _compute_peak_shift_from_volume(session, port_name, lane_type)
    if volume_peak is not None:
        return volume_peak, "volume"
    shifts = {1: shift_1_min, 2: shift_2_min, 3: shift_3_min}
    return max(shifts, key=shifts.get), "default"


def _valid_employee_roles_for_port(session: Session, port_name: str) -> set[str]:
    """The baseline scenario's configured PortConfig.employee_role values
    for a port -- the vocabulary a roster rule's job_family must match
    (see _validate_job_family). Returns an empty set if the port has no
    PortConfig rows yet, in which case validation is skipped rather than
    blocking roster setup before port config exists."""
    baseline = get_or_create_baseline(session)
    rows = session.query(PortConfig.employee_role).filter(
        PortConfig.scenario_id == baseline.id,
        PortConfig.port_name == port_name,
        PortConfig.employee_role.isnot(None),
    ).distinct().all()
    return {r[0] for r in rows if r[0]}


def _validate_job_family(session: Session, port_name: str, job_family: str) -> None:
    """job_family (QMORosterRule) and employee_role (PortConfig/Employee)
    are meant to be the same real-world role, but were previously two
    unconnected free-text vocabularies (confirmed: nothing in the codebase
    ever cross-referenced them). This closes that gap -- a roster rule can
    only be created for a role the port's real config already knows about."""
    valid_roles = _valid_employee_roles_for_port(session, port_name)
    if valid_roles and job_family not in valid_roles:
        raise ValueError(
            f"job_family {job_family!r} does not match any configured employee role "
            f"for port {port_name!r}. Configured roles: {sorted(valid_roles)}"
        )


def list_employee_roles_for_port(port_name: str) -> list[str]:
    """The port's configured employee roles (PortConfig, baseline scenario)
    -- the vocabulary a roster rule's job_family must match. Used by the
    roster rules editor to populate a job_family dropdown instead of free
    text. Empty list means no PortConfig uploaded yet for this port."""
    session = get_session()
    try:
        return sorted(_valid_employee_roles_for_port(session, port_name))
    finally:
        session.close()


def list_roster_rules(port_name: str | None = None) -> list[dict[str, Any]]:
    session = get_session()
    try:
        baseline = get_or_create_baseline(session)
        query = session.query(QMORosterRule)
        if port_name:
            query = query.filter(QMORosterRule.port_name == port_name)
        rows = query.order_by(
            QMORosterRule.port_name, QMORosterRule.lane_type, QMORosterRule.job_family
        ).all()
        result = []
        for r in rows:
            employee = session.query(Employee).filter_by(
                scenario_id=baseline.id, port_name=r.port_name,
                lane_type=r.lane_type, employee_role=r.job_family,
            ).first()
            if employee is None:
                continue
            row = _roster_rule_dict(r, (employee.shift_1, employee.shift_2, employee.shift_3))
            row["totalEmployees"] = employee.total_employees
            row["employeeId"] = employee.id
            row["productivityPerHour"] = employee.productivity_per_hour
            row["peakShift"], row["peakShiftSource"] = _derive_peak_shift(
                session, r.port_name, r.lane_type, employee.shift_1, employee.shift_2, employee.shift_3,
            )
            result.append(row)
        return result
    finally:
        session.close()


def create_roster_only_employee(values: dict[str, Any]) -> dict[str, Any]:
    """Create staffing that belongs to the shift roster, not port capacity.

    Deliberately creates no PortConfig row, so the role cannot become a QMO
    processing stage or participate in lane/capacity calculations.
    """
    port_name = _clean_text(values.get("port_name"))
    lane_type = _clean_text(values.get("lane_type"))
    job_family = _clean_text(values.get("job_family"))
    if not port_name or not job_family:
        raise ValueError("port_name and job_family are required")
    if lane_type not in {"Passenger", "Cargo"}:
        raise ValueError("lane_type must be Passenger or Cargo")

    counts: dict[str, int] = {}
    for field in ("shift_1", "shift_2", "shift_3", "total_employees"):
        value = values.get(field)
        try:
            numeric = float(value)
        except (TypeError, ValueError) as exc:
            raise ValueError(f"{field} must be a nonnegative whole number") from exc
        if isinstance(value, bool) or not math.isfinite(numeric) or numeric < 0 or not numeric.is_integer():
            raise ValueError(f"{field} must be a nonnegative whole number")
        counts[field] = int(numeric)
    minimum = counts["shift_1"] + counts["shift_2"] + counts["shift_3"]
    if counts["total_employees"] < minimum:
        raise ValueError(f"total_employees must be at least the sum of all shifts ({minimum})")
    try:
        productivity = float(values.get("productivity_per_hour"))
    except (TypeError, ValueError) as exc:
        raise ValueError("productivity_per_hour must be positive and finite") from exc
    if isinstance(values.get("productivity_per_hour"), bool) or not math.isfinite(productivity) or productivity <= 0:
        raise ValueError("productivity_per_hour must be positive and finite")

    session = get_session()
    try:
        baseline = get_or_create_baseline(session)
        key = {
            "port_name": port_name, "lane_type": lane_type,
            "employee_role": job_family,
        }
        if session.query(Employee).filter_by(scenario_id=baseline.id, **key).first() is not None:
            raise ValueError("An employee group already exists for this port, category, and role")
        if session.query(QMORosterRule).filter_by(
            port_name=port_name, lane_type=lane_type, job_family=job_family,
        ).first() is not None:
            raise ValueError("A roster rule already exists for this port, category, and role")

        employee = Employee(
            scenario_id=baseline.id, **key,
            shift_1=counts["shift_1"], shift_2=counts["shift_2"], shift_3=counts["shift_3"],
            total_employees=counts["total_employees"], productivity_per_hour=productivity,
        )
        peak_shift, peak_shift_source = _derive_peak_shift(
            session, port_name, lane_type,
            counts["shift_1"], counts["shift_2"], counts["shift_3"],
        )
        rule = QMORosterRule(
            port_name=port_name, lane_type=lane_type, job_family=job_family,
            surplus_count=0, productivity_per_hour=productivity, peak_shift=peak_shift,
        )
        session.add_all([employee, rule])
        session.commit()
        session.refresh(employee)
        session.refresh(rule)
        result = _roster_rule_dict(
            rule, (employee.shift_1, employee.shift_2, employee.shift_3), employee,
        )
        result["employeeId"] = employee.id
        result["peakShiftSource"] = peak_shift_source
        return result
    except Exception:
        session.rollback()
        raise
    finally:
        session.close()


def _sync_legacy_productivity(session, row, baseline_id, values):
    """Legacy rule writes must update the authoritative Employee fact too."""
    if "productivity_per_hour" not in values:
        return
    value = values["productivity_per_hour"]
    try:
        number = float(value)
        if isinstance(value, bool) or not math.isfinite(number) or number <= 0:
            raise ValueError()
    except (TypeError, ValueError):
        raise ValueError("productivity_per_hour must be positive and finite")
    employee = session.query(Employee).filter_by(scenario_id=baseline_id, port_name=row.port_name, lane_type=row.lane_type, employee_role=row.job_family).first()
    if employee is None:
        raise ValueError("Upload the matching Employee group before editing productivity")
    employee.productivity_per_hour = number
    row.productivity_per_hour = number  # compatibility mirror, never a read authority
    _clear_results(session, scenario_id=baseline_id, port_name=row.port_name)
    session.query(QMORosterAssignment).filter_by(port_name=row.port_name).delete(synchronize_session=False)


def create_roster_rule(values: dict[str, Any]) -> dict[str, Any]:
    session = get_session()
    try:
        port_name = _clean_text(values.get("port_name"))
        lane_type = _clean_text(values.get("lane_type"))
        job_family = _clean_text(values.get("job_family"))
        if not port_name or not lane_type or not job_family:
            raise ValueError("port_name, lane_type, and job_family are required")
        existing = session.query(QMORosterRule).filter(
            QMORosterRule.port_name == port_name,
            QMORosterRule.lane_type == lane_type,
            QMORosterRule.job_family == job_family,
        ).first()
        if existing is not None:
            raise ValueError("A roster rule already exists for this port, lane type, and job family")
        _validate_job_family(session, port_name, job_family)

        row = QMORosterRule(port_name=port_name, lane_type=lane_type, job_family=job_family, surplus_count=0)
        for key in _ROSTER_RULE_INT_FIELDS:
            if key in values and values[key] is not None:
                try:
                    setattr(row, key, int(values[key]))
                except (TypeError, ValueError) as exc:
                    raise ValueError(f"{key} must be an integer") from exc
        for key in _ROSTER_RULE_FLOAT_FIELDS:
            if key in values and values[key] is not None:
                try:
                    setattr(row, key, float(values[key]))
                except (TypeError, ValueError) as exc:
                    raise ValueError(f"{key} must be a number") from exc
        if "notes" in values:
            row.notes = _clean_text(values.get("notes"))

        baseline = get_or_create_baseline(session)
        _sync_legacy_productivity(session, row, baseline.id, values)
        shift_counts = _employee_shift_counts(session, baseline.id, port_name, lane_type, job_family)
        row.peak_shift, peak_shift_source = _derive_peak_shift(session, port_name, lane_type, *shift_counts)
        session.add(row)
        session.commit()
        session.refresh(row)
        employee = session.query(Employee).filter_by(scenario_id=baseline.id, port_name=row.port_name, lane_type=row.lane_type, employee_role=row.job_family).first()
        result = _roster_rule_dict(row, shift_counts, employee)
        result["peakShiftSource"] = peak_shift_source
    finally:
        session.close()
    return result


def update_roster_rule(rule_id: int, values: dict[str, Any]) -> dict[str, Any]:
    session = get_session()
    try:
        row = session.query(QMORosterRule).filter(QMORosterRule.id == rule_id).first()
        if row is None:
            raise ValueError(f"Roster rule {rule_id} not found")
        if "rotation_pattern" in values:
            if values["rotation_pattern"] not in ("inherit", "fixed", "rotate_after_rest"):
                raise ValueError("Unknown rotation pattern")
            row.rotation_pattern = values["rotation_pattern"]
        for key in _ROSTER_RULE_INT_FIELDS:
            if key in values and values[key] is not None:
                try:
                    setattr(row, key, int(values[key]))
                except (TypeError, ValueError) as exc:
                    raise ValueError(f"{key} must be an integer") from exc
        for key in _ROSTER_RULE_FLOAT_FIELDS:
            if key in values and values[key] is not None:
                try:
                    setattr(row, key, float(values[key]))
                except (TypeError, ValueError) as exc:
                    raise ValueError(f"{key} must be a number") from exc
        if "notes" in values:
            row.notes = _clean_text(values.get("notes"))

        baseline = get_or_create_baseline(session)
        _sync_legacy_productivity(session, row, baseline.id, values)
        shift_counts = _employee_shift_counts(session, baseline.id, row.port_name, row.lane_type, row.job_family)
        # peak_shift is never client-editable -- re-derive it from current
        # volume data every time the rule is saved, so it stays current if
        # fresh data has been uploaded since the rule was created.
        row.peak_shift, peak_shift_source = _derive_peak_shift(
            session, row.port_name, row.lane_type, *shift_counts
        )
        # Rule inputs changed: any previously generated assignments are stale.
        deleted = session.query(QMORosterAssignment).filter(
            QMORosterAssignment.rule_id == row.id
        ).delete(synchronize_session=False)
        session.commit()
        session.refresh(row)
        employee = session.query(Employee).filter_by(scenario_id=baseline.id, port_name=row.port_name, lane_type=row.lane_type, employee_role=row.job_family).first()
        result = _roster_rule_dict(row, shift_counts, employee)
        result["cleared_assignments"] = deleted
        result["peakShiftSource"] = peak_shift_source
    finally:
        session.close()
    return result


def delete_roster_rule(rule_id: int) -> dict[str, Any]:
    session = get_session()
    try:
        row = session.query(QMORosterRule).filter(QMORosterRule.id == rule_id).first()
        if row is None:
            raise ValueError(f"Roster rule {rule_id} not found")
        session.delete(row)
        session.commit()
    finally:
        session.close()
    return {"id": rule_id, "deleted": True}


def get_roster_rule_surplus_suggestion(rule_id: int) -> dict[str, Any]:
    """Advisory suggestion for a rule's surplus_count, derived from real
    traffic volume and the rule's own `productivity_per_hour` config
    (vehicles/hour per employee for this job_family/lane_type -- a
    business-supplied number, not inferred). Never written back
    automatically -- surplus_count stays a manual field the business edits
    explicitly."""
    session = get_session()
    try:
        row = session.query(QMORosterRule).filter(QMORosterRule.id == rule_id).first()
        if row is None:
            raise ValueError(f"Roster rule {rule_id} not found")
        baseline = get_or_create_baseline(session)
        shift_1, shift_2, shift_3 = _employee_shift_counts(
            session, baseline.id, row.port_name, row.lane_type, row.job_family
        )
        hourly_totals = _hourly_totals_for(session, row.port_name, row.lane_type)
        employee = session.query(Employee).filter_by(scenario_id=baseline.id, port_name=row.port_name, lane_type=row.lane_type, employee_role=row.job_family).first()
        peak_shift, _ = _derive_peak_shift(session, row.port_name, row.lane_type, shift_1, shift_2, shift_3)
        suggestion = roster_engine.suggest_surplus(
            hourly_totals=hourly_totals,
            shift_windows=qmo.SHIFTS,
            peak_shift=peak_shift,
            shift_1_min=shift_1,
            shift_2_min=shift_2,
            shift_3_min=shift_3,
            current_surplus=row.surplus_count,
            productivity_per_employee=employee.productivity_per_hour if employee else None,
            **peak_hours.configured_peak_options(),
        )
        return {
            "ruleId": row.id,
            "portName": row.port_name,
            "suggestedSurplus": suggestion.suggested_surplus,
            "currentSurplus": suggestion.current_surplus,
            "peakShift": suggestion.peak_shift,
            "productivityPerEmployee": suggestion.productivity_per_employee,
            "peakHourVolume": suggestion.peak_hour_volume,
            "baselineHourlyVolume": suggestion.baseline_hourly_volume,
            "reasoning": suggestion.reasoning,
            "needsHumanReview": suggestion.needs_human_review,
            "reviewReasons": suggestion.review_reasons,
        }
    finally:
        session.close()


def get_roster_port_settings(port_name: str) -> dict[str, Any]:
    session = get_session()
    try:
        row = session.query(QMORosterPortSettings).filter(
            QMORosterPortSettings.port_name == port_name,
        ).first()
        if row is None:
            return {
                "portName": port_name,
                "workDays": roster_engine.DEFAULT_WORK_DAYS,
                "restDays": roster_engine.DEFAULT_REST_DAYS,
                "rotationPattern": "fixed", "cycleStartDate": "2026-01-01",
            }
        return {
            "portName": port_name,
            "workDays": row.work_days,
            "restDays": row.rest_days,
            "rotationPattern": row.rotation_pattern, "cycleStartDate": row.cycle_start_date,
        }
    finally:
        session.close()


def update_roster_port_settings(port_name: str, values: dict[str, Any]) -> dict[str, Any]:
    session = get_session()
    try:
        row = session.query(QMORosterPortSettings).filter(
            QMORosterPortSettings.port_name == port_name,
        ).first()
        if row is None:
            row = QMORosterPortSettings(port_name=port_name)
            session.add(row)
        if "rotation_pattern" in values:
            if values["rotation_pattern"] not in ("fixed", "rotate_after_rest"):
                raise ValueError("Unknown rotation pattern")
            row.rotation_pattern = values["rotation_pattern"]
        if "cycle_start_date" in values:
            from datetime import date as calendar_date
            try:
                parsed = calendar_date.fromisoformat(values["cycle_start_date"])
                if parsed.isoformat() != values["cycle_start_date"]:
                    raise ValueError()
            except (TypeError, ValueError):
                raise ValueError("Cycle start date must be YYYY-MM-DD")
            row.cycle_start_date = parsed.isoformat()
        for key, attr in (("work_days", "work_days"), ("rest_days", "rest_days")):
            if key in values and values[key] is not None:
                try:
                    value = int(values[key])
                except (TypeError, ValueError) as exc:
                    raise ValueError(f"{key} must be an integer") from exc
                if isinstance(values[key], bool) or str(value) != str(values[key]) or not 1 <= value <= 365:
                    raise ValueError(f"{key} must be a whole number between 1 and 365")
                setattr(row, attr, value)
        session.flush()
        session.query(QMORosterAssignment).filter(
            QMORosterAssignment.port_name == port_name,
        ).delete(synchronize_session=False)
        session.commit()
        session.refresh(row)
        return {
            "portName": port_name,
            "workDays": row.work_days,
            "restDays": row.rest_days,
            "rotationPattern": row.rotation_pattern, "cycleStartDate": row.cycle_start_date,
        }
    finally:
        session.close()


def generate_roster(
    port_name: str, month: str, overrides: dict[int, dict[str, int]] | None = None,
    version: str = "legacy",
) -> dict[str, Any]:
    """Generate the monthly roster grid.

    Structural headcount is read fresh from baseline Employee for every
    rule (see _employee_shift_counts) -- never from the rule's own storage,
    since QMORosterRule no longer stores it. `overrides`, if given, is an
    optional one-time adjustment per rule_id
    ({rule_id: {"shift_1_min": .., "shift_2_min": .., "shift_3_min": ..}})
    used only to build this one grid -- it is never written to Employee or
    QMORosterRule, fulfilling "edit not saved, just makes the table."
    """
    overrides = overrides or {}
    session = get_session()
    try:
        if not port_name:
            raise ValueError("port_name is required")
        if not month or len(month) != 7 or month[4] != "-":
            raise ValueError("month must be formatted as YYYY-MM")

        if version not in {"legacy", "overlap_v2"}:
            raise ValueError("version must be legacy or overlap_v2")
        baseline = get_or_create_baseline(session)
        settings = get_roster_port_settings(port_name)
        rules = session.query(QMORosterRule).filter(
            QMORosterRule.port_name == port_name,
        ).all()

        assignments_created = 0
        all_warnings: list[dict[str, Any]] = []
        for rule in rules:
            employee = session.query(Employee).filter_by(
                scenario_id=baseline.id, port_name=rule.port_name,
                lane_type=rule.lane_type, employee_role=rule.job_family,
            ).first()
            if employee is None or employee.total_employees is None:
                raise ValueError(f"Upload employee CSV with Total Employees for {rule.port_name} / {rule.lane_type} / {rule.job_family}")
            rule.total_employees = employee.total_employees
            required_by_date = _monthly_required_staff(
                rule.port_name, rule.lane_type, month, employee.productivity_per_hour,
            )
            hourly_required = (_monthly_hourly_required_staff(
                rule.port_name, rule.lane_type, month, employee.productivity_per_hour,
            ) if version == "overlap_v2" else {})
            session.query(QMORosterAssignment).filter(
                QMORosterAssignment.rule_id == rule.id,
                QMORosterAssignment.month == month,
            ).delete(synchronize_session=False)

            # Transient attributes only -- not mapped columns on
            # QMORosterRule anymore, so nothing here is ever persisted.
            # Kept purely so roster.generate_month's existing interface
            # (rule.shift_1_min etc.) needs no changes.
            shift_1, shift_2, shift_3 = _employee_shift_counts(
                session, baseline.id, rule.port_name, rule.lane_type, rule.job_family
            )
            rule.peak_shift, _ = _derive_peak_shift(
                session, rule.port_name, rule.lane_type, shift_1, shift_2, shift_3
            )
            rule_overrides = overrides.get(rule.id, {})
            unknown = set(rule_overrides) - {"shift_1_min", "shift_2_min", "shift_3_min"}
            if unknown:
                raise ValueError(f"Unknown roster override fields: {sorted(unknown)}")
            values = []
            for key, default in (("shift_1_min", shift_1), ("shift_2_min", shift_2), ("shift_3_min", shift_3)):
                try:
                    value = int(rule_overrides.get(key, default))
                except (TypeError, ValueError) as exc:
                    raise ValueError(f"{key} override must be an integer") from exc
                if value < 0:
                    raise ValueError(f"{key} override must be non-negative")
                if isinstance(rule_overrides.get(key, default), bool) or float(rule_overrides.get(key, default)) != value:
                    raise ValueError(f"{key} override must be a whole number")
                values.append(value)
            if sum(values) > employee.total_employees:
                raise ValueError("Shift minimums cannot exceed Total Employees")
            rule.shift_1_min, rule.shift_2_min, rule.shift_3_min = values

            result = roster_engine.generate_month(
                rule, month,
                work_days=settings["workDays"],
                rest_days=settings["restDays"],
                rotation_pattern=rule.rotation_pattern if rule.rotation_pattern != "inherit" else settings["rotationPattern"],
                cycle_start_date=settings["cycleStartDate"],
                required_by_date=None if version == "overlap_v2" else required_by_date,
            )
            if version == "overlap_v2":
                result = roster_engine.rebalance_to_overlap(result, rule, hourly_required, qmo.SHIFTS)
            forecast_days = set(required_by_date)
            result.rows = [row for row in result.rows if row.date in forecast_days]
            for r in result.rows:
                daily_required = list(required_by_date[r.date])
                session.add(QMORosterAssignment(
                    rule_id=rule.id,
                    port_name=rule.port_name,
                    lane_type=rule.lane_type,
                    job_family=rule.job_family,
                    month=month,
                    employee_code=r.employee_code,
                    assigned_shift=r.assigned_shift,
                    date=r.date,
                    code=r.code,
                    rest_day=r.rest_day,
                    status_code=r.status_code,
                    required_staff=daily_required[r.assigned_shift - 1],
                    required_staff_by_shift=json.dumps(daily_required),
                    required_staff_by_hour=json.dumps(list(hourly_required.get(r.date, ()))) if hourly_required else None,
                    roster_version=version,
                ))
                assignments_created += 1
            all_warnings.extend(
                {
                    "ruleId": w.rule_id,
                    "laneType": w.lane_type,
                    "jobFamily": w.job_family,
                    "shift": w.shift,
                    "date": w.date,
                    "required": w.required,
                    "available": w.available,
                    "gap": w.gap,
                }
                for w in result.warnings
            )
        session.commit()
        return {
            "portName": port_name,
            "month": month,
            "rulesProcessed": len(rules),
            "assignmentsCreated": assignments_created,
            "shiftHours": _shift_hours(),
            "demandSource": "rased_forecast",
            "version": version,
            "warnings": sorted(all_warnings, key=lambda row: (row["date"], row["shift"], row["ruleId"])),
        }
    finally:
        session.close()


def get_roster_grid(port_name: str, month: str) -> dict[str, Any]:
    session = get_session()
    try:
        rows = session.query(QMORosterAssignment).filter(
            QMORosterAssignment.port_name == port_name,
            QMORosterAssignment.month == month,
        ).order_by(
            QMORosterAssignment.job_family, QMORosterAssignment.employee_code, QMORosterAssignment.date
        ).all()

        days = sorted({row.date for row in rows})
        by_employee: dict[str, dict[str, Any]] = {}
        for r in rows:
            entry = by_employee.setdefault(r.employee_code, {
                "ruleId": r.rule_id,
                "laneType": r.lane_type,
                "jobFamily": r.job_family,
                "employeeCode": r.employee_code,
                "assignedShift": r.assigned_shift,
                "baseAssignedShift": r.assigned_shift,
                "cells": {},
                "restDayOrdinals": {},
                "cellStatuses": {},
            })
            if entry["assignedShift"] != r.assigned_shift:
                entry["assignedShift"] = 0
            entry["cells"][r.date] = r.code
            if r.rest_day is not None:
                entry["restDayOrdinals"][r.date] = r.rest_day
            if r.status_code:
                entry["cellStatuses"][r.date] = r.status_code

        for entry in by_employee.values():
            statuses = entry["cellStatuses"]
            if any(value.startswith(roster_engine.OVERLAP_PREFIX) for value in statuses.values()):
                entry["assignedShift"] = 0
            entry["recalledDays"] = sum(value == "RECALLED" for value in statuses.values())
            entry["compensatoryRestDays"] = sum(value == "COMP_REST" for value in statuses.values())
            entry["overtimeDays"] = sum(value.startswith(roster_engine.OVERTIME_PREFIX) for value in statuses.values())
            consecutive = maximum = 0
            for day in days:
                if entry["cells"].get(day) == roster_engine.REST_CODE:
                    consecutive = 0
                else:
                    consecutive += 1
                    maximum = max(maximum, consecutive)
            entry["maxConsecutiveWorkDays"] = maximum
            entry["restCompliance"] = "balanced" if entry["recalledDays"] == entry["compensatoryRestDays"] else "pending"

        # Recompute warnings from the generated assignment snapshot itself.
        # This preserves one-time manager overrides without persisting them
        # back into baseline Employee rows.
        rules = session.query(QMORosterRule).filter(
            QMORosterRule.port_name == port_name,
        ).all()
        warnings: list[dict[str, Any]] = []
        daily_summary: list[dict[str, Any]] = []
        for rule in rules:
            rule_rows = [row for row in rows if row.rule_id == rule.id]
            is_overlap = any(row.roster_version == "overlap_v2" for row in rule_rows)
            requirements_by_day: dict[str, list[int]] = {}
            hourly_requirements_by_day: dict[str, list[int]] = {}
            for day in days:
                snapshot_row = next((row for row in rule_rows if row.date == day and row.required_staff_by_shift), None)
                requirements_by_day[day] = json.loads(snapshot_row.required_staff_by_shift) if snapshot_row else [0, 0, 0]
                hourly_requirements_by_day[day] = (
                    json.loads(snapshot_row.required_staff_by_hour)
                    if snapshot_row and snapshot_row.required_staff_by_hour else []
                )
            for day in days:
                if is_overlap and len(hourly_requirements_by_day[day]) == 24:
                    day_rows = [row for row in rule_rows if row.date == day and row.code != roster_engine.REST_CODE]
                    coverage = [0] * 24
                    for row in day_rows:
                        hours = roster_engine.overlap_hours(row)
                        if hours is None:
                            start, end, _ = qmo.SHIFTS[row.assigned_shift - 1]
                            hours = roster_engine._hours_in_window(start, end)
                        for hour in hours:
                            coverage[hour] += 1
                    required_hours = hourly_requirements_by_day[day]
                    for shift, (start, end, _name) in enumerate(qmo.SHIFTS, 1):
                        hours = roster_engine._hours_in_window(start, end)
                        peak_hour = max(hours, key=lambda h: required_hours[h] - coverage[h])
                        if coverage[peak_hour] < required_hours[peak_hour]:
                            warnings.append({
                                "ruleId": rule.id, "laneType": rule.lane_type,
                                "jobFamily": rule.job_family, "shift": shift, "date": day,
                                "required": required_hours[peak_hour], "available": coverage[peak_hour],
                                "gap": required_hours[peak_hour] - coverage[peak_hour],
                            })
                else:
                    for shift in (1, 2, 3):
                        required = requirements_by_day[day][shift - 1]
                        available = sum(1 for row in rule_rows if row.date == day and roster_engine._covers_shift(row, shift))
                        if available < required:
                            warnings.append({
                                "ruleId": rule.id, "laneType": rule.lane_type,
                                "jobFamily": rule.job_family, "shift": shift, "date": day,
                                "required": required, "available": available, "gap": required - available,
                            })
            for day in days:
                day_rows = [row for row in rule_rows if row.date == day]
                if not day_rows:
                    continue
                resting = sum(row.code == roster_engine.REST_CODE for row in day_rows)
                overtime = sum(roster_engine.overtime_shift(row) is not None for row in day_rows)
                available = len(day_rows) - resting + overtime
                minima = {shift: requirements_by_day[day][shift - 1] for shift in (1, 2, 3)}
                minimum = sum(minima.values())
                counts = {shift: sum(roster_engine._covers_shift(row, shift) for row in day_rows) for shift in (1, 2, 3)}
                if is_overlap and len(hourly_requirements_by_day[day]) == 24:
                    coverage = [0] * 24
                    for row in day_rows:
                        if row.code == roster_engine.REST_CODE:
                            continue
                        hours = roster_engine.overlap_hours(row)
                        if hours is None:
                            start, end, _ = qmo.SHIFTS[row.assigned_shift - 1]
                            hours = roster_engine._hours_in_window(start, end)
                        for hour in hours:
                            coverage[hour] += 1
                    required_hours = hourly_requirements_by_day[day]
                    shortage = sum(
                        max(0, max(
                            (required_hours[h] - coverage[h]
                             for h in roster_engine._hours_in_window(start, end)),
                            default=0,
                        ))
                        for start, end, _ in qmo.SHIFTS
                    )
                    surplus = max(0, available - minimum)
                else:
                    shortage = sum(max(0, minima[shift] - counts[shift]) for shift in (1, 2, 3))
                    surplus = sum(max(0, counts[shift] - minima[shift]) for shift in (1, 2, 3))
                daily_summary.append({
                    "ruleId": rule.id, "laneType": rule.lane_type, "jobFamily": rule.job_family,
                    "date": day, "totalEmployees": len(day_rows), "resting": resting,
                    "available": available, "overtime": overtime, "minimum": minimum,
                    "surplus": surplus,
                    "shortage": shortage,
                })

        return {
            "portName": port_name,
            "month": month,
            "shiftHours": _shift_hours(),
            "days": days,
            "rows": sorted(by_employee.values(), key=roster_engine.roster_row_sort_key),
            "warnings": sorted(warnings, key=lambda row: (row["date"], row["shift"], row["ruleId"])),
            "dailySummary": daily_summary,
            "version": rows[0].roster_version if rows else None,
        }
    finally:
        session.close()


def calculate(
    scenario_id: int,
    port_name: str | None = None,
    date: str | None = None,
) -> dict[str, Any]:
    session = get_session()
    try:
        get_scenario(session, scenario_id)
        result = run_qmo(
            session,
            str(CONFIG_PATH),
            scenario_id,
            port_name=port_name,
            date=date,
        )
        if "error" in result:
            raise ValueError(result["error"])
        return result
    finally:
        session.close()


def latest_baseline_id() -> int | None:
    session = get_session()
    try:
        baseline = session.query(Scenario).filter(Scenario.is_baseline == True).first()
        return int(baseline.id) if baseline else None
    finally:
        session.close()


def get_lanes(
    scenario_id: int,
    port_name: str,
    date: str | None = None,
    hour: int | None = None,
    stage: str | None = None,
    status: str | None = None,
    limit: int = 1000,
) -> list[dict[str, Any]]:
    session = get_session()
    try:
        query = session.query(QMOLanes).filter(QMOLanes.scenario_id == scenario_id, QMOLanes.port_name == port_name)
        if date:
            query = query.filter(QMOLanes.date == date)
        if hour is not None:
            query = query.filter(QMOLanes.hour == hour)
        if stage:
            query = query.filter(QMOLanes.stage == stage)
        if status:
            query = query.filter(QMOLanes.status == status)
        rows = query.order_by(QMOLanes.date, QMOLanes.hour).limit(limit).all()
        return [
            {
                "portName": r.port_name,
                "laneType": r.lane_type,
                "direction": r.direction,
                "stage": r.stage,
                "typeTrack": r.type_track,
                "date": r.date,
                "shift": r.shift,
                "hour": r.hour,
                "stageVolume": r.stage_volume,
                "requiredLanes": r.ideal_lanes_uncapped,
                "idealLanes": r.ideal_lanes,
                "availableLanes": r.available_lanes,
                "lanesToOpen": r.lanes_to_open,
                "employeesAssigned": r.employees_assigned,
                "availableManpower": r.available_manpower,
                "employeeConstrained": r.employee_constrained,
                "laneCapacity": r.lane_capacity,
                "vehiclesToWait": r.vehicles_to_wait,
                "vehiclesNoWait": r.vehicles_no_wait,
                "utilizationPct": r.utilization_pct,
                "status": r.status,
                "suggestedExtraLanes": r.suggested_extra_lanes,
                "suggestedExtraStaff": r.suggested_extra_staff,
            }
            for r in rows
        ]
    finally:
        session.close()


def get_forecast_dates(port_name: str) -> list[str]:
    frame = data_store.get_forecast_dataframe()
    port_code = qmo.PORT_NAME_TO_CODE.get(port_name)
    if port_code is not None and "PORT_CD" in frame:
        frame = frame[frame["PORT_CD"] == port_code]
    elif "PORT_NAME" in frame:
        frame = frame[frame["PORT_NAME"] == port_name]
    column = "DATE_STR" if "DATE_STR" in frame else "DATE"
    raw_dates = frame[column].dropna().tolist() if column in frame else []

    normalized = pd.to_datetime(pd.Series(raw_dates, dtype="object"), errors="coerce")
    return sorted({value.strftime("%Y-%m-%d") for value in normalized if not pd.isna(value)})


def get_daily_metrics(
    scenario_id: int,
    port_name: str,
    date: str | None = None,
) -> list[dict[str, Any]]:
    session = get_session()
    try:
        query = session.query(QMODailyMetrics).filter(
            QMODailyMetrics.scenario_id == scenario_id,
            QMODailyMetrics.port_name == port_name,
        )
        if date:
            query = query.filter(QMODailyMetrics.date == date)
        rows = query.order_by(QMODailyMetrics.date).all()
        return [
            {
                "laneType": r.lane_type,
                "direction": r.direction,
                "typeTrack": r.type_track,
                "date": r.date,
                "processTimeMedian": r.total_process_time_sec_median,
                "processTimeMean": r.total_process_time_sec_mean,
                "waitTimeMedian": r.total_wait_time_sec_median,
                "waitTimeMean": r.total_wait_time_sec_mean,
                "waitTimePctMean": r.wait_time_pct_mean,
            }
            for r in rows
        ]
    finally:
        session.close()


def _status_color(status: str | None) -> str:
    s = (status or "").strip().lower()
    if s == "critical":
        return "red"
    if s == "warning":
        return "amber"
    return "green"


def _lane_type(value: str | None) -> str:
    v = (value or "").strip().lower()
    if "passenger" in v:
        return "passenger_car"
    if "truck" in v or "cargo" in v:
        return "truck"
    return "inspection"


def get_shift_summaries(scenario_id: int, port_name: str, date: str | None = None) -> list[dict[str, Any]]:
    session = get_session()
    try:
        query = session.query(QMOShiftSummary).filter(
            QMOShiftSummary.scenario_id == scenario_id,
            QMOShiftSummary.port_name == port_name,
        )
        if date:
            query = query.filter(QMOShiftSummary.date == date)
        rows = query.order_by(QMOShiftSummary.date, QMOShiftSummary.shift).all()
        return [
            {
                "laneType": r.lane_type,
                "direction": r.direction,
                "date": r.date,
                "shift": r.shift,
                "lanesOpen": r.lanes_open,
                "requiredLanes": r.required_lanes,
                "availableLanes": r.available_lanes,
                "laneGap": r.lane_gap,
                "capacityIssueCount": r.capacity_issue_count,
                "bottleneckStage": r.bottleneck_stage,
                "bottleneckLaneType": r.bottleneck_lane_type,
                "bottleneckDirection": r.bottleneck_direction,
                "bottleneckRequiredLanes": r.bottleneck_required_lanes,
                "bottleneckAvailableLanes": r.bottleneck_available_lanes,
                "bottleneckLaneGap": r.bottleneck_lane_gap,
                "employeesAssigned": r.employees_assigned,
                "requiredStaff": r.required_staff,
                "availableStaff": r.available_staff,
                "staffGap": r.staff_gap,
                "staffIssueCount": r.staff_issue_count,
                "bottleneckRole": r.bottleneck_role,
                "bottleneckRequiredStaff": r.bottleneck_required_staff,
                "bottleneckAvailableStaff": r.bottleneck_available_staff,
                "bottleneckStaffGap": r.bottleneck_staff_gap,
                "availableManpower": r.available_manpower,
                "utilizationPct": r.utilization_pct,
                "status": r.status,
            }
            for r in rows
        ]
    finally:
        session.close()


def get_dashboard_resources(
    port_cd: int | None = None,
    port_name: str | None = None,
    date: str | None = None,
    scenario_id: int | None = None,
) -> dict[str, Any] | None:
    if port_name is None:
        port_name = port_name_for_code(port_cd)
    if port_name is None:
        return None
    if scenario_id is None:
        scenario_id = latest_baseline_id()
    if scenario_id is None:
        return None

    session = get_session()
    try:
        date_candidates: list[str] = []
        if date:
            parsed = pd.to_datetime(date, errors="coerce")
            qmo_date = parsed.strftime("%Y-%m-%d") if not pd.isna(parsed) else date
            legacy_date = parsed.strftime("%d-%b-%y") if not pd.isna(parsed) else date
            date_candidates = list(dict.fromkeys([date, qmo_date, legacy_date]))

        query = session.query(QMOShiftSummary).filter(
            QMOShiftSummary.scenario_id == scenario_id,
            QMOShiftSummary.port_name == port_name,
        )
        if date_candidates:
            query = query.filter(QMOShiftSummary.date.in_(date_candidates))
        shifts = query.order_by(QMOShiftSummary.shift).all()

        lane_query = session.query(QMOLanes).filter(
            QMOLanes.scenario_id == scenario_id,
            QMOLanes.port_name == port_name,
        )
        if date_candidates:
            lane_query = lane_query.filter(QMOLanes.date.in_(date_candidates))
        lanes = lane_query.all()

        if date_candidates and not shifts and not lanes:
            latest_date = session.query(QMOShiftSummary.date).filter(
                QMOShiftSummary.scenario_id == scenario_id,
                QMOShiftSummary.port_name == port_name,
            ).order_by(QMOShiftSummary.date.desc()).limit(1).scalar()
            if latest_date:
                shifts = session.query(QMOShiftSummary).filter(
                    QMOShiftSummary.scenario_id == scenario_id,
                    QMOShiftSummary.port_name == port_name,
                    QMOShiftSummary.date == latest_date,
                ).order_by(QMOShiftSummary.shift).all()
                lanes = session.query(QMOLanes).filter(
                    QMOLanes.scenario_id == scenario_id,
                    QMOLanes.port_name == port_name,
                    QMOLanes.date == latest_date,
                ).all()
    finally:
        session.close()

    if not shifts and not lanes:
        return None

    by_shift: dict[str, dict[str, Any]] = {}
    for row in shifts:
        item = by_shift.setdefault(
            row.shift,
            {
                "shiftId": row.shift.lower().replace(" ", "-"),
                "shiftName": row.shift,
                "shiftNameEn": row.shift,
                "startTime": "00:00",
                "endTime": "23:59",
                "totalEmployees": 0,
                "activeLanes": 0,
                "checkpointAllocation": 0,
                "xrayAllocation": 0,
                "utilizationPercent": 0,
                "operationalLoad": 0,
                "statusColor": "green",
            },
        )
        item["totalEmployees"] += int(row.employees_assigned or 0)
        item["activeLanes"] += int(row.lanes_open or 0)
        item["checkpointAllocation"] += int(row.employees_assigned or 0)
        item["utilizationPercent"] = max(item["utilizationPercent"], int(row.utilization_pct or 0))
        item["operationalLoad"] = item["utilizationPercent"]
        if _status_color(row.status) == "red":
            item["statusColor"] = "red"
        elif _status_color(row.status) == "amber" and item["statusColor"] != "red":
            item["statusColor"] = "amber"

    lane_allocations = []
    for idx, row in enumerate(lanes, start=1):
        lane_allocations.append(
            {
                "laneId": f"{row.stage}-{row.shift}-{row.hour}-{idx}",
                "laneType": _lane_type(row.lane_type),
                "assignedShift": row.shift,
                "forecastLoad": int(row.stage_volume or row.effective_volume or 0),
                "staffCount": int(row.employees_assigned or 0),
                "utilizationPercent": int(row.utilization_pct or 0),
                "checkpointAssigned": int(row.employees_assigned or 0),
                "xrayAssigned": 0,
            }
        )

    shift_summaries = list(by_shift.values())
    checkpoint_total = sum(int(s["checkpointAllocation"]) for s in shift_summaries)
    xray_total = sum(int(s["xrayAllocation"]) for s in shift_summaries)
    return {
        "shiftSummaries": shift_summaries,
        "laneAllocations": lane_allocations,
        "totalCheckpointStaff": checkpoint_total,
        "totalXrayStaff": xray_total,
        "totalInspectionResources": len(lane_allocations),
    }
