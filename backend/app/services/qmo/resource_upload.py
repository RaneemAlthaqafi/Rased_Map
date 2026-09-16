"""Validated, atomic replacement of baseline capacity and staffing inputs.

The "employee" file's structural headcount (shift_1/2/3) writes to
`Employee` (baseline scenario) -- the one source of truth for both QMO's
capacity math and the roster (see Employee's docstring in models.py).
`Employee` never changes except through this explicit admin upload.

The same file's roster-only extra (productivity_per_hour) writes to
`QMORosterRule`, keyed identically (port_name, lane_type, job_family),
preserving that row's `surplus_count`/`on_leave_*`/`notes` if it already
exists -- those are roster-specific and aren't part of this file.
"""
import io
import math

import pandas as pd

from . import service
from .models import Employee, PortConfig, QMORosterAssignment, QMORosterRule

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
    "Productivity per Hour": "productivity_per_hour",
}
NUMBERS = {"stage_pct", "num_lanes", "process_time_sec", "max_wait_min",
           "lanes_per_employee", "shift_1_min", "shift_2_min", "shift_3_min",
           "productivity_per_hour"}
INTEGERS = {"num_lanes", "shift_1_min", "shift_2_min", "shift_3_min"}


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
        # job_family (-> Employee.employee_role) must match a real employee
        # role -- from this same upload's port file if one was given, else
        # the port's existing PortConfig (same rule service.create_roster_rule
        # enforces).
        if employee_rows is not None:
            valid_roles_by_port: dict[str, set[str]] = {}
            if ports is not None:
                for row in ports:
                    if row.get("employee_role"):
                        valid_roles_by_port.setdefault(row["port_name"], set()).add(row["employee_role"])
            for row in employee_rows:
                port = row["port_name"]
                if port not in valid_roles_by_port:
                    valid_roles_by_port[port] = service._valid_employee_roles_for_port(session, port)
                valid = valid_roles_by_port[port]
                if valid and row["job_family"] not in valid:
                    raise ValueError(
                        f"real_employee: job_family {row['job_family']!r} does not match any "
                        f"configured employee role for port {port!r}: {sorted(valid)}"
                    )

        baseline = service.get_or_create_baseline(session)
        result = {"baseline_id": baseline.id, "port_config_rows": None, "employee_rows": None}
        names = set()

        if ports is not None:
            session.query(PortConfig).filter(PortConfig.scenario_id == baseline.id).delete(synchronize_session=False)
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
                else:
                    session.add(Employee(
                        scenario_id=baseline.id, port_name=row["port_name"], lane_type=row["lane_type"],
                        employee_role=row["job_family"], shift_1=row["shift_1_min"],
                        shift_2=row["shift_2_min"], shift_3=row["shift_3_min"],
                    ))
            for key, existing_emp in existing_employees.items():
                if key not in seen_employee_keys:
                    session.delete(existing_emp)

            # Roster-only extras (productivity_per_hour) -> QMORosterRule,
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

        result["cleared_results"] = service._clear_results(session, scenario_id=baseline.id)
        session.commit()
    except Exception:
        session.rollback()
        raise
    finally:
        session.close()

    return {"status": "imported", **result, "ports": sorted(names)}
