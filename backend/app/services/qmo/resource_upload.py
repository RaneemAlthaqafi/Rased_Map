"""Atomic baseline capacity and employee uploads.

Employee owns shift minimums, total pool size and productivity. Roster rules
identify scheduling groups; uploads keep their legacy productivity field in sync
for older API clients. Roster generation reads staffing from Employee only.
"""
import io
import csv
import math

import pandas as pd

from . import service
from .models import Employee, PortConfig, QMORosterAssignment, QMORosterRule


def update_baseline_employee(employee_id: int, values: dict) -> dict:
    """Save one admin-edited employee group using the CSV validation contract."""
    fields = {"shift_1", "shift_2", "shift_3", "total_employees", "productivity_per_hour"}
    if set(values) != fields:
        raise ValueError(f"Provide exactly these fields: {', '.join(sorted(fields))}")
    session = service.get_session()
    try:
        employee = session.get(Employee, employee_id)
        if employee is None or not employee.scenario.is_baseline:
            raise ValueError("Baseline employee group not found")
        stream = io.StringIO()
        writer = csv.writer(stream)
        writer.writerow(EMPLOYEE_COLUMNS)
        writer.writerow([
            employee.port_name, employee.lane_type, employee.employee_role,
            values["shift_1"], values["shift_2"], values["shift_3"],
            values["total_employees"], values["productivity_per_hour"],
        ])
        row = parse_csv(stream.getvalue().encode(), "real_employee")[0]
        employee.shift_1, employee.shift_2, employee.shift_3 = (row[f"shift_{i}_min"] for i in (1, 2, 3))
        employee.total_employees = row["total_employees"]
        employee.productivity_per_hour = row["productivity_per_hour"]
        rule = session.query(QMORosterRule).filter_by(
            port_name=employee.port_name, lane_type=employee.lane_type, job_family=employee.employee_role,
        ).first()
        if rule is None:
            rule = QMORosterRule(port_name=employee.port_name, lane_type=employee.lane_type, job_family=employee.employee_role)
            session.add(rule)
        rule.productivity_per_hour = employee.productivity_per_hour
        rule.peak_shift, _ = service._derive_peak_shift(
            session, employee.port_name, employee.lane_type, employee.shift_1, employee.shift_2, employee.shift_3,
        )
        results = service._clear_results(session, scenario_id=employee.scenario_id, port_name=employee.port_name)
        assignments = session.query(QMORosterAssignment).filter_by(port_name=employee.port_name).delete(synchronize_session=False)
        session.commit()
        return {"id": employee.id, "cleared_results": results, "cleared_assignments": assignments}
    except Exception:
        session.rollback()
        raise
    finally:
        session.close()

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
    "Port Name": "port_name",
    "Lane Type (Trucks / Passenger Vehicles)": "lane_type",
    "Employee Roles": "job_family",
    "Shift 1": "shift_1_min", "Shift 2": "shift_2_min", "Shift 3": "shift_3_min",
    "Total Employees": "total_employees",
    "Productivity per Hour": "productivity_per_hour",
}
NUMBERS = {"stage_pct", "num_lanes", "process_time_sec", "max_wait_min",
           "lanes_per_employee", "shift_1_min", "shift_2_min", "shift_3_min",
           "productivity_per_hour", "total_employees"}
INTEGERS = {"num_lanes", "shift_1_min", "shift_2_min", "shift_3_min", "total_employees"}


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
    if kind == "real_employee" and (extra := set(df.columns) - set(columns)):
        raise ValueError(f"{kind}: unexpected columns: {', '.join(sorted(extra))}")
    if df.empty:
        raise ValueError(f"{kind}: file contains no data rows")
    rows, seen = [], set()
    for index, source in df.iterrows():
        row = {}
        for column, field in columns.items():
            value = source[column].strip()
            if field in NUMBERS:
                try:
                    number = float(value.rstrip("%") if field == "stage_pct" else value)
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
        if kind == "real_employee":
            if row["lane_type"] not in {"Passenger", "Cargo"}:
                raise ValueError(f"{kind}, row {index + 2}: lane type must be Passenger or Cargo")
            minimum = sum(row[f"shift_{shift}_min"] for shift in (1, 2, 3))
            if row["total_employees"] < minimum:
                raise ValueError(f"{kind}, row {index + 2}: Total Employees must be at least the sum of Shift 1, Shift 2 and Shift 3 ({minimum})")
            if row["productivity_per_hour"] <= 0:
                raise ValueError(f"{kind}, row {index + 2}: Productivity per Hour must be positive")
        keys = ("port_name", "lane_type", "direction", "type_track", "stage") if kind == "real_port" else ("port_name", "lane_type", "job_family")
        key = tuple(row[field] for field in keys)
        if key in seen:
            raise ValueError(f"{kind}, row {index + 2}: duplicate entry for {' / '.join(key)}")
        seen.add(key)
        rows.append(row)
    return rows


def replace_resources(port_content: bytes | None, employee_content: bytes | None) -> dict:
    # Validate both files before changing any persistent data.
    ports = parse_csv(port_content, "real_port") if port_content is not None else None
    employee_rows = parse_csv(employee_content, "real_employee") if employee_content is not None else None
    if ports is None and employee_rows is None:
        raise ValueError("Upload at least one real_port or real_employee CSV file")

    session = service.get_session()
    try:
        baseline = service.get_or_create_baseline(session)
        touched_capacity_ports = {row["port_name"] for row in ports} if ports is not None else set()
        touched_employee_ports = {row["port_name"] for row in employee_rows} if employee_rows is not None else set()
        configured = {(p.port_name, p.lane_type, p.employee_role) for p in session.query(PortConfig).filter_by(scenario_id=baseline.id) if p.port_name not in touched_capacity_ports}
        if ports is not None:
            configured.update((p["port_name"], p["lane_type"], p["employee_role"]) for p in ports)
        for row in employee_rows or []:
            if (row["port_name"], row["lane_type"], row["job_family"]) not in configured:
                raise ValueError(f"real_employee: port, lane type and role must match uploaded baseline capacity: {row['port_name']} / {row['lane_type']} / {row['job_family']}")
        # A capacity-only replacement must not orphan retained Employee groups.
        for employee in session.query(Employee).filter_by(scenario_id=baseline.id):
            if employee.port_name in touched_capacity_ports - touched_employee_ports and (employee.port_name, employee.lane_type, employee.employee_role) not in configured:
                raise ValueError("Capacity removes an existing employee group; upload matching Employee rows for that port in the same request")

        result = {"baseline_id": baseline.id, "port_config_rows": None, "employee_rows": None}
        names = set()

        if ports is not None:
            touched_capacity_ports = {row["port_name"] for row in ports}
            session.query(PortConfig).filter(PortConfig.scenario_id == baseline.id, PortConfig.port_name.in_(touched_capacity_ports)).delete(synchronize_session=False)
            session.add_all([PortConfig(scenario_id=baseline.id, **row) for row in ports])
            result["port_config_rows"] = len(ports)
            names.update(row["port_name"] for row in ports)

        if employee_rows is not None:
            touched_ports = {row["port_name"] for row in employee_rows}
            session.query(QMORosterAssignment).filter(
                QMORosterAssignment.port_name.in_(touched_ports)
            ).delete(synchronize_session=False)

            # Structural headcount -> Employee (baseline scenario), scoped
            # to only the ports this file mentions -- other ports' rows are
            # left untouched.
            existing_employees = {
                (e.port_name, e.lane_type, e.employee_role): e
                for e in session.query(Employee).filter(
                    Employee.scenario_id == baseline.id,
                    Employee.port_name.in_(touched_ports),
                ).all()
            }
            seen_employee_keys = set()
            for row in employee_rows:
                key = (row["port_name"], row["lane_type"], row["job_family"])
                seen_employee_keys.add(key)
                existing_emp = existing_employees.get(key)
                if existing_emp is not None:
                    existing_emp.shift_1 = row["shift_1_min"]
                    existing_emp.shift_2 = row["shift_2_min"]
                    existing_emp.shift_3 = row["shift_3_min"]
                    existing_emp.total_employees = row["total_employees"]
                    existing_emp.productivity_per_hour = row["productivity_per_hour"]
                else:
                    session.add(Employee(
                        scenario_id=baseline.id, port_name=row["port_name"], lane_type=row["lane_type"],
                        employee_role=row["job_family"], shift_1=row["shift_1_min"],
                        shift_2=row["shift_2_min"], shift_3=row["shift_3_min"],
                        total_employees=row["total_employees"], productivity_per_hour=row["productivity_per_hour"],
                    ))
            for key, existing_emp in existing_employees.items():
                if key not in seen_employee_keys:
                    session.delete(existing_emp)

            # Compatibility productivity mirror -> QMORosterRule,
            # preserving surplus_count/on_leave_*/notes for rules that
            # already exist -- those aren't part of this file. peak_shift
            # is re-derived from the freshly uploaded shift counts, same as
            # service.create_roster_rule does.
            existing_rules = {
                (r.port_name, r.lane_type, r.job_family): r
                for r in session.query(QMORosterRule)
                .filter(QMORosterRule.port_name.in_(touched_ports)).all()
            }
            seen_rule_keys = set()
            for row in employee_rows:
                key = (row["port_name"], row["lane_type"], row["job_family"])
                seen_rule_keys.add(key)
                peak_shift, _source = service._derive_peak_shift(
                    session, row["port_name"], row["lane_type"],
                    row["shift_1_min"], row["shift_2_min"], row["shift_3_min"],
                )
                existing_rule = existing_rules.get(key)
                if existing_rule is not None:
                    existing_rule.productivity_per_hour = row["productivity_per_hour"]
                    existing_rule.peak_shift = peak_shift
                else:
                    session.add(QMORosterRule(
                        port_name=row["port_name"], lane_type=row["lane_type"], job_family=row["job_family"],
                        productivity_per_hour=row["productivity_per_hour"],
                        surplus_count=0, peak_shift=peak_shift,
                    ))
            for key, existing_rule in existing_rules.items():
                if key not in seen_rule_keys:
                    session.delete(existing_rule)

            result["employee_rows"] = len(employee_rows)
            names.update(touched_ports)

        result["cleared_results"] = sum(service._clear_results(session, scenario_id=baseline.id, port_name=name) for name in names)
        session.commit()
    except Exception:
        session.rollback()
        raise
    finally:
        session.close()

    return {"status": "imported", **result, "ports": sorted(names)}
