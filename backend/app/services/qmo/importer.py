"""
Load CSV data into SQLite as the baseline scenario.
"""
import logging
import pathlib

import pandas as pd
from sqlalchemy.orm import Session

from .models import (
    Scenario, PortConfig, Employee, VolumePrediction,
    get_engine, create_all_tables, get_session_factory,
)

log = logging.getLogger(__name__)


def _safe_float(val, default=0.0):
    try:
        return float(val)
    except (ValueError, TypeError):
        return default


def _safe_int(val, default=0):
    try:
        return int(float(val))
    except (ValueError, TypeError):
        return default


def _date_for_qmo(val) -> str:
    parsed = pd.to_datetime(val, errors="coerce")
    if pd.isna(parsed):
        return str(val)
    return parsed.strftime("%d-%b-%y")


def import_port_config(session: Session, csv_path: str, scenario_id: int) -> int:
    df = pd.read_csv(csv_path, keep_default_na=False)
    rows = []
    for _, r in df.iterrows():
        pct = r["% of vehicles to complete this stage (% of total)"]
        if isinstance(pct, str):
            pct_raw = pct.strip()
            if pct_raw.endswith("%"):
                pct = float(pct_raw.rstrip("%")) / 100 if pct_raw.rstrip("%") else 0.0
            else:
                pct = float(pct_raw) if pct_raw else 0.0
        else:
            pct = float(pct) if pct else 0.0
        if pct > 1:
            pct = pct / 100

        role = r.get("Employee Roles", "None")
        if not role or str(role).strip().lower() == "none":
            role = None

        rows.append(PortConfig(
            scenario_id=scenario_id,
            port_name=r["Port Name"],
            lane_type=r["Lane Type (Trucks / Passenger Vehicles)"],
            direction=r["Journey Direction"],
            type_track=r["Type/Track"],
            stage=r["Stage in correct order"],
            stage_pct=float(pct),
            num_lanes=_safe_int(r["Number of Lanes"]),
            process_time_sec=_safe_float(r["Time Spent on Process (seconds)"]),
            max_wait_min=_safe_float(r["Maximum Acceptable Wait Time (Minutes)"]),
            lanes_per_employee=_safe_float(r["Lanes/Vehicles  handled per employee"], 1.0),
            employee_role=role,
        ))

    session.add_all(rows)
    session.commit()
    log.info("Imported %d port config rows (scenario %d)", len(rows), scenario_id)
    return len(rows)


def import_employees(session: Session, csv_path: str, scenario_id: int) -> int:
    df = pd.read_csv(csv_path)
    rows = []
    for _, r in df.iterrows():
        rows.append(Employee(
            scenario_id=scenario_id,
            port_name=r["Port Name"],
            employee_role=r["Employee Roles"],
            shift_1=int(r["Shift 1"]),
            shift_2=int(r["Shift 2"]),
            shift_3=int(r["Shift 3"]),
        ))

    session.add_all(rows)
    session.commit()
    log.info("Imported %d employee rows (scenario %d)", len(rows), scenario_id)
    return len(rows)


def import_volume(session: Session, csv_path: str) -> int:
    df = pd.read_csv(csv_path)

    rename = {
        "GGROUP": "GROUP", "DDATE": "DATE", "HHOUR": "HOUR",
        "LLOWER": "LOWER", "UUPPER": "UPPER",
    }
    df = df.rename(columns={k: v for k, v in rename.items() if k in df.columns})

    session.query(VolumePrediction).delete()

    rows = []
    for _, r in df.iterrows():
        rows.append(VolumePrediction(
            port_cd=int(r["PORT_CD"]),
            port_name=r.get("PORT_NAME", ""),
            group_id=int(r["GROUP"]),
            segment=r.get("SEGMENT", None),
            date=_date_for_qmo(r["DATE"]),
            hour=int(r["HOUR"]),
            tran_type_name=r["TRAN_TYPE_NAME"],
            predict=float(r["PREDICT"]),
            lower=float(r["LOWER"]) if pd.notna(r.get("LOWER")) else None,
            upper=float(r["UPPER"]) if pd.notna(r.get("UPPER")) else None,
            ratio=float(r["RATIO"]) if pd.notna(r.get("RATIO")) else None,
        ))

    session.add_all(rows)
    session.commit()
    log.info("Imported %d volume rows", len(rows))
    return len(rows)


def init_db(
    db_path: str = "qmo.db",
    port_csv: str = None,
    employee_csv: str = None,
    volume_csv: str = None,
):
    engine = get_engine(db_path)
    create_all_tables(engine)
    SessionLocal = get_session_factory(engine)
    session = SessionLocal()

    try:
        existing = session.query(Scenario).filter(Scenario.is_baseline == True).first()
        if existing:
            log.info("Baseline scenario already exists (id=%d), skipping import", existing.id)
            return engine

        baseline = Scenario(is_baseline=True)
        session.add(baseline)
        session.commit()
        log.info("Created baseline scenario (id=%d)", baseline.id)

        if port_csv and pathlib.Path(port_csv).exists():
            import_port_config(session, port_csv, baseline.id)
        if employee_csv and pathlib.Path(employee_csv).exists():
            import_employees(session, employee_csv, baseline.id)
        if volume_csv and pathlib.Path(volume_csv).exists():
            import_volume(session, volume_csv)
    finally:
        session.close()

    return engine


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    init_db(
        port_csv="../real_data/real_port_v2.csv",
        employee_csv="../test/real_employee.csv",
        volume_csv="../test/real_volume_sample.csv",
    )
