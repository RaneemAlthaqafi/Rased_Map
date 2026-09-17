"""
QMO calculation engine — reads from DB per scenario, runs QMO, writes results.
"""
import logging
from time import perf_counter
import numpy as np
import pandas as pd
from sqlalchemy.orm import Session
from .. import data_store

from . import qmo_real_config as qmo

from .models import (
    Scenario, PortConfig, Employee,
    QMOLanes, QMODailyMetrics, QMOShiftSummary,
)

log = logging.getLogger(__name__)


def _port_config_to_df(session: Session, scenario_id: int, port_name: str = None) -> pd.DataFrame:
    query = session.query(PortConfig).filter(PortConfig.scenario_id == scenario_id)
    if port_name:
        query = query.filter(PortConfig.port_name == port_name)

    data = [{
        qmo.PORT_COL:         r.port_name,
        qmo.LANE_TYPE_COL:    r.lane_type,
        qmo.DIRECTION_COL:    r.direction,
        "Type/Track":         r.type_track,
        qmo.STAGE_COL:        r.stage,
        qmo.PCT_COL:          r.stage_pct,
        qmo.LANES_COL:        r.num_lanes,
        qmo.PROCESS_TIME_COL: r.process_time_sec,
        qmo.WAIT_TIME_COL:    r.max_wait_min,
        qmo.LANES_PER_EMP:    r.lanes_per_employee,
        qmo.EMP_ROLE_COL:     r.employee_role,
    } for r in query.all()]
    return pd.DataFrame(data)


def _employees_to_df(session: Session, scenario_id: int, port_name: str = None) -> pd.DataFrame:
    query = session.query(Employee).filter(Employee.scenario_id == scenario_id)
    if port_name:
        query = query.filter(Employee.port_name == port_name)

    long_rows = []
    for r in query.all():
        for shift_name, count in [("Shift 1", r.shift_1), ("Shift 2", r.shift_2), ("Shift 3", r.shift_3)]:
            if count > 0:
                long_rows.append({
                    qmo.PORT_COL:      r.port_name,
                    qmo.LANE_TYPE_COL: r.lane_type,
                    qmo.EMP_ROLE_COL:  r.employee_role,
                    "shift":           shift_name,
                    "count":           count,
                })
    return pd.DataFrame(long_rows)


def _volume_to_df(session: Session, port_name: str = None) -> pd.DataFrame:
    source = data_store.get_forecast_dataframe()
    if source.empty:
        return pd.DataFrame()
    if port_name:
        port_code = qmo.PORT_NAME_TO_CODE.get(port_name)
        if port_code is not None:
            source = source[source["PORT_CD"] == port_code]
        else:
            source = source[source["PORT_NAME"] == port_name]
    out = source.copy()
    out["DATE"] = out.get("DATE_STR", out.get("DATE"))
    if "PREDICT_HOUR" in out:
        out["PREDICT"] = out["PREDICT_HOUR"]
    elif "TOTAL_PREDICT" in out:
        out["PREDICT"] = out["TOTAL_PREDICT"]
    elif "PREDICT" not in out and {"PREDICTED", "RATIO"}.issubset(out.columns):
        out["PREDICT"] = out["PREDICTED"] * out["RATIO"]
    if "PREDICT" not in out:
        raise ValueError("Canonical volume data has no usable hourly prediction column")
    if "TRAN_TYPE_NAME" not in out:
        out["TRAN_TYPE_NAME"] = "Common"
    return out


def _save_lanes(session: Session, lanes_df: pd.DataFrame, scenario_id: int):
    rows = []
    for _, r in lanes_df.iterrows():
        rows.append(QMOLanes(
            scenario_id=scenario_id,
            port_name=r.get(qmo.PORT_COL),
            lane_type=r.get(qmo.LANE_TYPE_COL),
            direction=r.get(qmo.DIRECTION_COL),
            stage=r.get(qmo.STAGE_COL),
            type_track=r.get("Type/Track"),
            date=str(r.get("date")),
            shift=r.get("shift"),
            hour=int(r.get("hour")),
            total_volume=int(r.get("total_volume", 0)),
            stage_volume=int(r.get("stage_volume", 0)),
            peak_factor=r.get("peak_factor"),
            effective_volume=int(r.get("effective_volume", 0)),
            ideal_lanes_uncapped=int(r.get("ideal_lanes_uncapped", 0)),
            ideal_lanes=int(r.get("ideal_lanes", 0)),
            available_lanes=int(r.get("available_lanes", 0)),
            lanes_to_open=int(r.get(qmo.LANES_COL, 0)),
            employee_role=r.get(qmo.EMP_ROLE_COL),
            ideal_emp_uncapped=int(r.get("ideal_emp_uncapped", 0)),
            ideal_emp_needed=int(r.get("ideal_emp_needed", 0)),
            employees_assigned=int(r.get("employees_assigned", 0)),
            available_manpower=int(r.get("available_manpower", 0)),
            employee_constrained=r.get("employee_constrained"),
            effective_lanes_per_emp=r.get("effective_lanes_per_emp"),
            lane_capacity=int(r.get("lane_capacity", 0)),
            vehicles_to_wait=int(r.get("vehicles_to_wait", 0)),
            vehicles_no_wait=int(r.get("vehicles_NO_wait", 0)),
            utilization_pct=r.get("utilization_pct"),
            status=r.get("status"),
            productivity_per_lane=r.get("productivity_per_lane"),
            productivity_per_employee=r.get("productivity_per_employee"),
            process_time_sec=r.get(qmo.PROCESS_TIME_COL),
            max_wait_min=r.get(qmo.WAIT_TIME_COL),
            lanes_per_employee=r.get(qmo.LANES_PER_EMP),
            is_weekend=bool(r.get("is_weekend", False)),
            sustained_peak=r.get("sustained_peak", "No"),
            sustained_peak_duration=int(r.get("sustained_peak_duration", 0)),
            sustained_peak_start=int(r["sustained_peak_start"]) if pd.notna(r.get("sustained_peak_start")) else None,
            accumulated_waiting_vehicles=int(r.get("accumulated_waiting_vehicles", 0)),
            suggested_extra_lanes=int(r.get("suggested_extra_lanes", 0)),
            suggested_extra_staff=int(r.get("suggested_extra_staff", 0)),
        ))
    session.add_all(rows)
    session.commit()
    return len(rows)


def _save_daily(session: Session, daily_df: pd.DataFrame, scenario_id: int):
    rows = []
    for _, r in daily_df.iterrows():
        rows.append(QMODailyMetrics(
            scenario_id=scenario_id,
            port_name=r.get(qmo.PORT_COL),
            lane_type=r.get(qmo.LANE_TYPE_COL),
            direction=r.get(qmo.DIRECTION_COL),
            type_track=r.get("Type/Track"),
            date=str(r.get("date")),
            total_process_time_sec_median=r.get("total_process_time_sec_median"),
            total_process_time_sec_mean=r.get("total_process_time_sec_mean"),
            total_process_time_sec_p90=r.get("total_process_time_sec_p90"),
            total_wait_time_sec_median=r.get("total_wait_time_sec_median"),
            total_wait_time_sec_mean=r.get("total_wait_time_sec_mean"),
            total_wait_time_sec_p90=r.get("total_wait_time_sec_p90"),
            wait_time_pct_median=r.get("wait_time_pct_median"),
            wait_time_pct_mean=r.get("wait_time_pct_mean"),
            wait_time_pct_p90=r.get("wait_time_pct_p90"),
        ))
    session.add_all(rows)
    session.commit()
    return len(rows)


def _save_shifts(session: Session, shift_df: pd.DataFrame, scenario_id: int):
    rows = []
    for _, r in shift_df.iterrows():
        rows.append(QMOShiftSummary(
            scenario_id=scenario_id,
            port_name=r.get(qmo.PORT_COL),
            lane_type=r.get(qmo.LANE_TYPE_COL),
            direction=r.get(qmo.DIRECTION_COL),
            date=str(r.get("date")),
            shift=r.get("shift"),
            lanes_open=int(r.get(qmo.LANES_COL, 0)),
            required_lanes=int(r.get("required_lanes", 0)),
            available_lanes=int(r.get("available_lanes", 0)),
            lane_gap=int(r.get("lane_gap", 0)),
            capacity_issue_count=int(r.get("capacity_issue_count", 0)),
            bottleneck_stage=r.get("bottleneck_stage"),
            bottleneck_lane_type=r.get("bottleneck_lane_type"),
            bottleneck_direction=r.get("bottleneck_direction"),
            bottleneck_required_lanes=int(r.get("bottleneck_required_lanes", 0)),
            bottleneck_available_lanes=int(r.get("bottleneck_available_lanes", 0)),
            bottleneck_lane_gap=int(r.get("bottleneck_lane_gap", 0)),
            employees_assigned=int(r.get("employees_assigned", 0)),
            required_staff=int(r.get("required_staff", 0)),
            available_staff=int(r.get("available_staff", 0)),
            staff_gap=int(r.get("staff_gap", 0)),
            staff_issue_count=int(r.get("staff_issue_count", 0)),
            bottleneck_role=r.get("bottleneck_role"),
            bottleneck_required_staff=int(r.get("bottleneck_required_staff", 0)),
            bottleneck_available_staff=int(r.get("bottleneck_available_staff", 0)),
            bottleneck_staff_gap=int(r.get("bottleneck_staff_gap", 0)),
            available_manpower=r.get("available_manpower"),
            utilization_pct=r.get("utilization_pct"),
            status=r.get("status"),
        ))
    session.add_all(rows)
    session.commit()
    return len(rows)


def run_qmo(
    session: Session,
    config_path: str,
    scenario_id: int,
    port_name: str = None,
    date: str = None,
) -> dict:
    started_at = perf_counter()
    qmo.load_config(config_path)

    raw_volume_df = _volume_to_df(session, port_name)
    if raw_volume_df.empty:
        return {"error": f"No volume data for {port_name or 'any port'}"}

    volume_df = qmo.load_volume_from_df(raw_volume_df)
    normalized_date = None
    if date:
        parsed_date = pd.to_datetime(date, errors="coerce")
        if pd.isna(parsed_date):
            raise ValueError(f"Invalid calculation date: {date}")
        normalized_date = parsed_date.strftime("%Y-%m-%d")
        volume_df = volume_df[volume_df["date"] == parsed_date.date()]
        if volume_df.empty:
            raise ValueError(f"No volume data for {port_name or 'any port'} on {normalized_date}")
    port_df = _port_config_to_df(session, scenario_id, port_name)
    if port_df.empty:
        return {"error": f"No port config for {port_name or 'any port'} in scenario {scenario_id}"}

    employee_df = _employees_to_df(session, scenario_id, port_name)

    configured_ports = set(port_df[qmo.PORT_COL].unique())
    volume_df = volume_df[volume_df["port"].isin(configured_ports)]
    if not employee_df.empty:
        employee_df = employee_df[employee_df[qmo.PORT_COL].isin(configured_ports)]

    lanes_df = qmo.compute_lanes_and_manpower(port_df, employee_df, volume_df)
    if lanes_df.empty:
        return {"error": "No lanes computed — check volume/port data match"}

    lanes_df = qmo.enrich_sustained_peak(lanes_df)

    # Clear previous results for this scenario (and port if specified)
    for model in [QMOLanes, QMODailyMetrics, QMOShiftSummary]:
        q = session.query(model).filter(model.scenario_id == scenario_id)
        if port_name:
            q = q.filter(model.port_name == port_name)
        if normalized_date:
            q = q.filter(model.date == normalized_date)
        q.delete()
    session.commit()

    lanes_count = _save_lanes(session, lanes_df, scenario_id)

    dates = sorted(lanes_df["date"].unique())
    daily_frames = []
    vid_counter = 1

    for date in dates:
        lanes_slice = lanes_df[lanes_df["date"] == date]
        volume_slice = volume_df[volume_df["date"] == date]

        vehicle_stage_df, vid_counter = qmo.generate_vehicle_stage_allocations(
            lanes_slice, volume_slice, vid_counter_start=vid_counter
        )
        if not vehicle_stage_df.empty:
            _, daily_df = qmo.compute_time_metrics(vehicle_stage_df)
            daily_frames.append(daily_df)

    daily_count = 0
    if daily_frames:
        daily_combined = pd.concat(daily_frames, ignore_index=True)
        daily_count = _save_daily(session, daily_combined, scenario_id)

    shift_df = qmo.compute_shift_summary(lanes_df)
    shift_count = _save_shifts(session, shift_df, scenario_id)

    return {
        "scenario_id": scenario_id,
        "port": port_name or "all",
        "lanes_rows": lanes_count,
        "daily_metrics_rows": daily_count,
        "shift_summary_rows": shift_count,
        "dates_processed": len(dates),
        "duration_ms": round((perf_counter() - started_at) * 1000),
    }


def create_scenario_from_baseline(
    session: Session,
    *,
    owner_user_id: str | None = None,
    port_cd: int | None = None,
    port_name: str | None = None,
) -> Scenario:
    baseline = session.query(Scenario).filter(Scenario.is_baseline == True).first()
    if not baseline:
        raise ValueError("No baseline scenario found")

    new_scenario = Scenario(
        is_baseline=False,
        owner_user_id=owner_user_id,
        port_cd=port_cd,
    )
    session.add(new_scenario)
    session.commit()

    config_query = session.query(PortConfig).filter(PortConfig.scenario_id == baseline.id)
    if port_name:
        config_query = config_query.filter(PortConfig.port_name == port_name)
    config_rows = config_query.all()
    if port_name and not config_rows:
        session.delete(new_scenario)
        session.commit()
        raise ValueError(f"No baseline QMO configuration found for {port_name}")
    for pc in config_rows:
        session.add(PortConfig(
            scenario_id=new_scenario.id,
            port_name=pc.port_name,
            lane_type=pc.lane_type,
            direction=pc.direction,
            type_track=pc.type_track,
            stage=pc.stage,
            stage_pct=pc.stage_pct,
            num_lanes=pc.num_lanes,
            process_time_sec=pc.process_time_sec,
            max_wait_min=pc.max_wait_min,
            lanes_per_employee=pc.lanes_per_employee,
            employee_role=pc.employee_role,
        ))

    employee_query = session.query(Employee).filter(Employee.scenario_id == baseline.id)
    if port_name:
        employee_query = employee_query.filter(Employee.port_name == port_name)
    for emp in employee_query.all():
        session.add(Employee(
            scenario_id=new_scenario.id,
            port_name=emp.port_name,
            lane_type=emp.lane_type,
            employee_role=emp.employee_role,
            shift_1=emp.shift_1,
            shift_2=emp.shift_2,
            shift_3=emp.shift_3,
            total_employees=emp.total_employees,
            productivity_per_hour=emp.productivity_per_hour,
        ))

    session.commit()
    return new_scenario
