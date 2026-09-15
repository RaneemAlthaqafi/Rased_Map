"""Rased-facing service wrapper for the ZATCA/QMO calculation engine."""
from __future__ import annotations

import os
import shutil
from pathlib import Path
from typing import Any

import pandas as pd
from sqlalchemy import func
from sqlalchemy.orm import Session

from ...config import DATA_DIR
from .. import data_store
from .. import peak_hours
from . import qmo_real_config as qmo
from .engine import create_scenario_from_baseline, run_qmo
from .importer import import_employees, import_port_config, import_volume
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
    VolumePrediction,
    create_all_tables,
    get_engine,
    get_session_factory,
)
from . import roster as roster_engine

MODULE_DIR = Path(__file__).resolve().parent
DEFAULT_CONFIG_PATH = MODULE_DIR / "config" / "config.json"
SEED_DB_PATH = Path(os.getenv("QMO_SEED_DB_PATH", str(MODULE_DIR / "qmo.db")))
DB_PATH = Path(os.getenv("QMO_DB_PATH", str(DATA_DIR / "qmo.db")))
CONFIG_PATH = Path(os.getenv("QMO_CONFIG_PATH", str(DEFAULT_CONFIG_PATH)))

_engine = None
_SessionLocal = None


def init_qmo() -> None:
    """Initialize the local QMO SQLite database and load business config."""
    global _engine, _SessionLocal
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    refresh_from_seed = os.getenv("QMO_REFRESH_DB_FROM_SEED", "0") == "1"
    if SEED_DB_PATH.exists() and (refresh_from_seed or not DB_PATH.exists()):
        shutil.copy2(SEED_DB_PATH, DB_PATH)
    _engine = get_engine(str(DB_PATH))
    create_all_tables(_engine)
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
        if not scenario.is_baseline:
            raise ValueError("Port configuration can only be changed on the admin baseline")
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
        get_scenario(session, scenario_id)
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

    Falls back to QMO's own `volume_predictions` snapshot (populated via the
    QMO-specific CSV upload or an explicit sync) only if nothing is loaded
    in `data_store` for this port -- e.g. a QMO-only environment that never
    uploaded through the main channel. Aggregates every available hour
    across all dates on file (not just one day) so the result reflects the
    port's typical pattern, since a roster rule's peak_shift is a fixed
    choice for the whole rotation. Returns None (caller falls back to a
    simple default) when neither source has data for this port/lane_type."""
    qmo.load_config(str(CONFIG_PATH))
    port_cd = qmo.PORT_NAME_TO_CODE.get(port_name)
    if port_cd is None:
        return None
    group_ids = [gid for gid, type_ in qmo.GROUP_TYPE_MAP.items() if type_ == lane_type]
    if not group_ids:
        return None

    hourly_totals = data_store.get_hourly_totals_all_dates(port_cd, group_ids)
    if not hourly_totals:
        rows = (
            session.query(VolumePrediction.hour, func.sum(VolumePrediction.predict))
            .filter(
                VolumePrediction.port_cd == port_cd,
                VolumePrediction.group_id.in_(group_ids),
            )
            .group_by(VolumePrediction.hour)
            .all()
        )
        if not rows:
            return None
        hourly_totals = {int(hour): float(total or 0) for hour, total in rows}

    best_shift_name = peak_hours.busiest_window(hourly_totals, qmo.SHIFTS)
    if best_shift_name is None:
        return None
    return _shift_number_for_name(best_shift_name)


def _roster_rule_dict(r: QMORosterRule) -> dict[str, Any]:
    return {
        "id": r.id,
        "portName": r.port_name,
        "laneType": r.lane_type,
        "jobFamily": r.job_family,
        "shift1Min": r.shift_1_min,
        "shift2Min": r.shift_2_min,
        "shift3Min": r.shift_3_min,
        "totalEmployees": r.total_employees,
        "onLeaveMin": r.on_leave_min,
        "onLeaveMax": r.on_leave_max,
        "withoutLeaveCount": r.without_leave_count,
        "surplusCount": r.surplus_count,
        "peakShift": r.peak_shift,
        "notes": r.notes,
    }


_ROSTER_RULE_INT_FIELDS = {
    "shift_1_min", "shift_2_min", "shift_3_min", "total_employees",
    "on_leave_min", "on_leave_max", "without_leave_count", "surplus_count",
}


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


def list_roster_rules(port_name: str | None = None) -> list[dict[str, Any]]:
    session = get_session()
    try:
        query = session.query(QMORosterRule)
        if port_name:
            query = query.filter(QMORosterRule.port_name == port_name)
        rows = query.order_by(
            QMORosterRule.port_name, QMORosterRule.lane_type, QMORosterRule.job_family
        ).all()
        return [_roster_rule_dict(r) for r in rows]
    finally:
        session.close()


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

        row = QMORosterRule(
            port_name=port_name, lane_type=lane_type, job_family=job_family,
            shift_1_min=0, shift_2_min=0, shift_3_min=0, total_employees=0, surplus_count=0,
        )
        for key in _ROSTER_RULE_INT_FIELDS:
            if key in values and values[key] is not None:
                try:
                    setattr(row, key, int(values[key]))
                except (TypeError, ValueError) as exc:
                    raise ValueError(f"{key} must be an integer") from exc
        if "notes" in values:
            row.notes = _clean_text(values.get("notes"))
        row.peak_shift, peak_shift_source = _derive_peak_shift(
            session, port_name, lane_type, row.shift_1_min, row.shift_2_min, row.shift_3_min
        )
        session.add(row)
        session.commit()
        session.refresh(row)
        result = _roster_rule_dict(row)
        result["peakShiftSource"] = peak_shift_source
        return result
    finally:
        session.close()


def update_roster_rule(rule_id: int, values: dict[str, Any]) -> dict[str, Any]:
    session = get_session()
    try:
        row = session.query(QMORosterRule).filter(QMORosterRule.id == rule_id).first()
        if row is None:
            raise ValueError(f"Roster rule {rule_id} not found")
        for key in _ROSTER_RULE_INT_FIELDS:
            if key in values and values[key] is not None:
                try:
                    setattr(row, key, int(values[key]))
                except (TypeError, ValueError) as exc:
                    raise ValueError(f"{key} must be an integer") from exc
        if "notes" in values:
            row.notes = _clean_text(values.get("notes"))
        # peak_shift is never client-editable -- re-derive it from current
        # volume data every time the rule is saved, so it stays current if
        # fresh data has been uploaded since the rule was created.
        row.peak_shift, peak_shift_source = _derive_peak_shift(
            session, row.port_name, row.lane_type, row.shift_1_min, row.shift_2_min, row.shift_3_min
        )
        # Rule inputs changed: any previously generated assignments are stale.
        deleted = session.query(QMORosterAssignment).filter(
            QMORosterAssignment.rule_id == row.id
        ).delete(synchronize_session=False)
        session.commit()
        session.refresh(row)
        result = _roster_rule_dict(row)
        result["cleared_assignments"] = deleted
        result["peakShiftSource"] = peak_shift_source
        return result
    finally:
        session.close()


def delete_roster_rule(rule_id: int) -> dict[str, Any]:
    session = get_session()
    try:
        row = session.query(QMORosterRule).filter(QMORosterRule.id == rule_id).first()
        if row is None:
            raise ValueError(f"Roster rule {rule_id} not found")
        session.delete(row)
        session.commit()
        return {"id": rule_id, "deleted": True}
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
            }
        return {
            "portName": port_name,
            "workDays": row.work_days,
            "restDays": row.rest_days,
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
        for key, attr in (("work_days", "work_days"), ("rest_days", "rest_days")):
            if key in values and values[key] is not None:
                try:
                    value = int(values[key])
                except (TypeError, ValueError) as exc:
                    raise ValueError(f"{key} must be an integer") from exc
                if value <= 0:
                    raise ValueError(f"{key} must be positive")
                setattr(row, attr, value)
        session.commit()
        session.refresh(row)
        return {
            "portName": port_name,
            "workDays": row.work_days,
            "restDays": row.rest_days,
        }
    finally:
        session.close()


def generate_roster(port_name: str, month: str) -> dict[str, Any]:
    session = get_session()
    try:
        if not port_name:
            raise ValueError("port_name is required")
        if not month or len(month) != 7 or month[4] != "-":
            raise ValueError("month must be formatted as YYYY-MM")

        settings = get_roster_port_settings(port_name)
        rules = session.query(QMORosterRule).filter(
            QMORosterRule.port_name == port_name,
        ).all()

        assignments_created = 0
        all_warnings: list[dict[str, Any]] = []
        for rule in rules:
            session.query(QMORosterAssignment).filter(
                QMORosterAssignment.rule_id == rule.id,
                QMORosterAssignment.month == month,
            ).delete(synchronize_session=False)

            result = roster_engine.generate_month(
                rule, month,
                work_days=settings["workDays"],
                rest_days=settings["restDays"],
            )
            for r in result.rows:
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
            "warnings": all_warnings,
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

        days = [d.isoformat() for d in roster_engine.days_in_month(month)]
        by_employee: dict[str, dict[str, Any]] = {}
        for r in rows:
            entry = by_employee.setdefault(r.employee_code, {
                "ruleId": r.rule_id,
                "laneType": r.lane_type,
                "jobFamily": r.job_family,
                "employeeCode": r.employee_code,
                "assignedShift": r.assigned_shift,
                "cells": {},
            })
            entry["cells"][r.date] = r.code

        # Recompute coverage warnings against the currently persisted rules,
        # so edits to minimums are reflected without needing to regenerate.
        rules = session.query(QMORosterRule).filter(
            QMORosterRule.port_name == port_name,
        ).all()
        settings = get_roster_port_settings(port_name)
        warnings: list[dict[str, Any]] = []
        for rule in rules:
            result = roster_engine.generate_month(
                rule, month,
                work_days=settings["workDays"],
                rest_days=settings["restDays"],
            )
            warnings.extend(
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

        return {
            "portName": port_name,
            "month": month,
            "shiftHours": _shift_hours(),
            "days": days,
            "rows": list(by_employee.values()),
            "warnings": warnings,
        }
    finally:
        session.close()


def import_csv_data(
    port_csv: str | None = None,
    employee_csv: str | None = None,
    volume_csv: str | None = None,
) -> dict[str, Any]:
    session = get_session()
    try:
        baseline = get_or_create_baseline(session)
        result: dict[str, Any] = {"baseline_id": baseline.id}
        if port_csv:
            session.query(PortConfig).filter(PortConfig.scenario_id == baseline.id).delete()
            _clear_results(session, scenario_id=baseline.id)
            session.commit()
            result["port_config_rows"] = import_port_config(session, port_csv, baseline.id)
        if employee_csv:
            session.query(Employee).filter(Employee.scenario_id == baseline.id).delete()
            _clear_results(session, scenario_id=baseline.id)
            session.commit()
            result["employee_rows"] = import_employees(session, employee_csv, baseline.id)
        if volume_csv:
            _clear_results(session)
            session.commit()
            result["volume_rows"] = import_volume(session, volume_csv)
        return result
    finally:
        session.close()


def sync_rased_volume_predictions() -> dict[str, Any]:
    """Copy currently loaded Rased hourly predictions into QMO volume_predictions."""
    with data_store._lock:
        df = data_store._df.copy() if data_store._df is not None else None

    if df is None or df.empty:
        raise ValueError("No Rased prediction data is loaded")
    required = {"PORT_CD", "GROUP", "DATE_STR", "HOUR"}
    if not required.issubset(df.columns):
        raise ValueError(f"Loaded Rased data is missing columns required by QMO: {sorted(required - set(df.columns))}")

    value_col = None
    for candidate in ("PREDICT_HOUR", "TOTAL_PREDICT", "PREDICTED", "VOLUME"):
        if candidate in df.columns:
            value_col = candidate
            break
    if value_col is None:
        raise ValueError("Loaded Rased data has no forecast value column for QMO volume")

    qmo.load_config(str(CONFIG_PATH))
    rows = []
    work = df.copy()
    work["GROUP"] = pd.to_numeric(work["GROUP"], errors="coerce")
    work["PORT_CD"] = pd.to_numeric(work["PORT_CD"], errors="coerce")
    work["HOUR"] = pd.to_numeric(work["HOUR"], errors="coerce")
    work[value_col] = pd.to_numeric(work[value_col], errors="coerce")
    work = work.dropna(subset=["PORT_CD", "GROUP", "HOUR", value_col])

    for _, r in work.iterrows():
        port_cd = int(r["PORT_CD"])
        group_id = int(r["GROUP"])
        track = str(r.get("TRAN_TYPE_NAME") or r.get("TYPE_TRACK") or "Common")
        date = pd.to_datetime(str(r["DATE_STR"]), errors="coerce")
        if pd.isna(date):
            continue
        rows.append(
            VolumePrediction(
                port_cd=port_cd,
                port_name=qmo.PORT_CODE_MAP.get(port_cd, str(r.get("PORT_NAME") or "")),
                group_id=group_id,
                segment=str(r.get("SEGMENT") or "rased"),
                date=date.strftime("%d-%b-%y"),
                hour=int(r["HOUR"]),
                tran_type_name=track,
                predict=float(r[value_col]),
                lower=float(r["LOWER"]) if pd.notna(r.get("LOWER")) else None,
                upper=float(r["UPPER"]) if pd.notna(r.get("UPPER")) else None,
                ratio=float(r["RATIO"]) if pd.notna(r.get("RATIO")) else None,
            )
        )

    session = get_session()
    try:
        cleared = _clear_results(session)
        session.query(VolumePrediction).delete()
        session.add_all(rows)
        session.commit()
        return {"volume_rows": len(rows), "value_column": value_col, "cleared_results": cleared}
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
    session = get_session()
    try:
        query = session.query(VolumePrediction.date)
        port_code = qmo.PORT_NAME_TO_CODE.get(port_name)
        if port_code is not None:
            query = query.filter(VolumePrediction.port_cd == port_code)
        else:
            query = query.filter(VolumePrediction.port_name == port_name)
        raw_dates = [row[0] for row in query.distinct().all() if row[0]]
    finally:
        session.close()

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
