"""Validated, atomic replacement of baseline capacity and staffing inputs."""
import io
import math

import pandas as pd

from . import service
from .models import Employee, PortConfig

PORT_COLUMNS = {
    "Port Name": "port_name",
    "Lane Type (Trucks / Passenger Vehicles)": "lane_type",
    "Journey Direction": "direction",
    "Type/Track": "type_track",
    "Stage in correct order": "stage",
    "% of vehicles to complete this stage (% of total)": "stage_pct",
    "Number of Lanes": "num_lanes",
    "Time Spent on Process (seconds)": "process_time_sec",
    "Maximum Acceptable Wait Time (Minutes)": "max_wait_min",
    "Lanes/Vehicles  handled per employee": "lanes_per_employee",
    "Employee Roles": "employee_role",
}
EMPLOYEE_COLUMNS = {
    "Port Name": "port_name", "Employee Roles": "employee_role",
    "Shift 1": "shift_1", "Shift 2": "shift_2", "Shift 3": "shift_3",
}
NUMBERS = {"stage_pct", "num_lanes", "process_time_sec", "max_wait_min",
           "lanes_per_employee", "shift_1", "shift_2", "shift_3"}
INTEGERS = {"num_lanes", "shift_1", "shift_2", "shift_3"}


def parse_csv(content: bytes, kind: str) -> list[dict]:
    columns = PORT_COLUMNS if kind == "real_port" else EMPLOYEE_COLUMNS
    try:
        df = pd.read_csv(io.BytesIO(content), dtype=str, keep_default_na=False, encoding="utf-8-sig")
    except (ValueError, UnicodeError, pd.errors.ParserError) as exc:
        raise ValueError(f"{kind}: invalid UTF-8 CSV file") from exc
    df.columns = df.columns.str.strip()
    if df.columns.duplicated().any():
        raise ValueError(f"{kind}: duplicate column names")
    missing = set(columns) - set(df.columns)
    if missing:
        raise ValueError(f"{kind}: missing columns: {', '.join(sorted(missing))}")
    if df.empty:
        raise ValueError(f"{kind}: file contains no data rows")
    rows, seen = [], set()
    for index, source in df.iterrows():
        row = {}
        for column, field in columns.items():
            value = source[column].strip()
            if field in NUMBERS:
                try:
                    number = float(value.rstrip("%"))
                    if field == "stage_pct" and (value.endswith("%") or number > 1):
                        number /= 100
                    if not math.isfinite(number) or number < 0:
                        raise ValueError()
                    if field == "stage_pct" and number > 1:
                        raise ValueError()
                    if field in {"process_time_sec", "lanes_per_employee"} and number == 0:
                        raise ValueError()
                    if field in INTEGERS and not number.is_integer():
                        raise ValueError()
                except ValueError as exc:
                    raise ValueError(f"{kind}, row {index + 2}: invalid {column}: {value!r}") from exc
                row[field] = int(number) if field in INTEGERS else number
            elif field == "employee_role" and kind == "real_port" and value.lower() in {"", "none"}:
                row[field] = None
            elif not value:
                raise ValueError(f"{kind}, row {index + 2}: {column} is required")
            else:
                row[field] = value
        keys = ("port_name", "lane_type", "direction", "type_track", "stage") if kind == "real_port" else ("port_name", "employee_role")
        key = tuple(row[field] for field in keys)
        if key in seen:
            raise ValueError(f"{kind}, row {index + 2}: duplicate entry for {' / '.join(key)}")
        seen.add(key)
        rows.append(row)
    return rows


def replace_resources(port_content: bytes | None, employee_content: bytes | None) -> dict:
    # Validate both files before changing any persistent data.
    ports = parse_csv(port_content, "real_port") if port_content is not None else None
    employees = parse_csv(employee_content, "real_employee") if employee_content is not None else None
    if ports is None and employees is None:
        raise ValueError("Upload at least one real_port or real_employee CSV file")
    session = service.get_session()
    try:
        baseline = service.get_or_create_baseline(session)
        result = {"baseline_id": baseline.id, "port_config_rows": None, "employee_rows": None}
        names = set()
        for model, rows, count_key in [(PortConfig, ports, "port_config_rows"), (Employee, employees, "employee_rows")]:
            if rows is not None:
                session.query(model).filter(model.scenario_id == baseline.id).delete(synchronize_session=False)
                session.add_all([model(scenario_id=baseline.id, **row) for row in rows])
                result[count_key] = len(rows)
                names.update(row["port_name"] for row in rows)
        result["cleared_results"] = service._clear_results(session, scenario_id=baseline.id)
        session.commit()
        return {"status": "imported", **result, "ports": sorted(names)}
    except Exception:
        session.rollback()
        raise
    finally:
        session.close()
