"""
QMO calculation engine — reads from DB per scenario, runs QMO, writes results.
"""
import logging
import numpy as np
import pandas as pd
from sqlalchemy.orm import Session

from . import qmo_real_config as qmo

from .models import (
    Scenario, PortConfig, Employee, VolumePrediction,
    QMOLanes, QMODailyMetrics, QMOShiftSummary,
    QMOVehicleLevel, QMOVehicleStage,
)

log = logging.getLogger(__name__)


def _int_or_none(value):
    if pd.isna(value):
        return None
    return int(value)


def _float_or_none(value):
    if pd.isna(value):
        return None
    return float(value)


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
                    qmo.EMP_ROLE_COL:  r.employee_role,
                    "shift":           shift_name,
                    "count":           count,
                })
    return pd.DataFrame(long_rows)


def _volume_to_df(session: Session, port_name: str = None) -> pd.DataFrame:
    query = session.query(VolumePrediction)
    if port_name:
        port_code = qmo.PORT_NAME_TO_CODE.get(port_name)
        if port_code is not None:
            query = query.filter(VolumePrediction.port_cd == port_code)
        else:
            query = query.filter(VolumePrediction.port_name == port_name)

    data = [{
        "PORT_CD":         r.port_cd,
        "GROUP":           r.group_id,
        "DATE":            r.date,
        "HOUR":            r.hour,
        "TRAN_TYPE_NAME":  r.tran_type_name,
        "PREDICT":         r.predict,
        "SEGMENT":         r.segment,
        "LOWER":           r.lower,
        "UPPER":           r.upper,
        "RATIO":           r.ratio,
    } for r in query.all()]
    return pd.DataFrame(data)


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
            employees_assigned=int(r.get("employees_assigned", 0)),
            available_manpower=r.get("available_manpower"),
            utilization_pct=r.get("utilization_pct"),
            status=r.get("status"),
        ))
    session.add_all(rows)
    session.commit()
    return len(rows)


def _save_vehicle_stage(session: Session, vehicle_stage_df: pd.DataFrame, scenario_id: int):
    rows = []
    for _, r in vehicle_stage_df.iterrows():
        rows.append(QMOVehicleStage(
            scenario_id=scenario_id,
            port_name=r.get(qmo.PORT_COL),
            lane_type=r.get(qmo.LANE_TYPE_COL),
            direction=r.get(qmo.DIRECTION_COL),
            type_track=r.get("Type/Track"),
            stage=r.get("stage") or r.get(qmo.STAGE_COL),
            date=str(r.get("date")),
            shift=r.get("shift"),
            hour=int(r.get("hour")),
            vehicle_id=str(r.get("VEHICLE_ID")),
            lane_id=_int_or_none(r.get("LANE_ID")),
            process_time_sec=_float_or_none(r.get(qmo.PROCESS_TIME_COL)),
            max_wait_min=_float_or_none(r.get(qmo.WAIT_TIME_COL)),
            volume=_int_or_none(r.get("volume")),
            vehicles_no_wait=_int_or_none(r.get("vehicles_NO_wait")),
        ))
    session.add_all(rows)
    session.commit()
    return len(rows)


def _save_vehicle_level(session: Session, vehicle_df: pd.DataFrame, scenario_id: int):
    rows = []
    for _, r in vehicle_df.iterrows():
        rows.append(QMOVehicleLevel(
            scenario_id=scenario_id,
            port_name=r.get(qmo.PORT_COL),
            lane_type=r.get(qmo.LANE_TYPE_COL),
            direction=r.get(qmo.DIRECTION_COL),
            type_track=r.get("Type/Track"),
            date=str(r.get("date")),
            shift=r.get("shift"),
            hour=int(r.get("hour")),
            vehicle_id=str(r.get("VEHICLE_ID")),
            total_process_time_sec=_float_or_none(r.get("total_process_time_sec")),
            total_wait_time_sec=_float_or_none(r.get("total_wait_time_sec")),
            wait_time_pct=_float_or_none(r.get("wait_time_pct")),
            total_process_time_min=_float_or_none(r.get("total_process_time_min")),
            total_wait_time_min=_float_or_none(r.get("total_wait_time_min")),
            max_wait_min=_float_or_none(r.get(qmo.WAIT_TIME_COL)),
        ))
    session.add_all(rows)
    session.commit()
    return len(rows)


def run_qmo(
    session: Session,
    config_path: str,
    scenario_id: int,
    port_name: str = None,
) -> dict:
    qmo.load_config(config_path)

    raw_volume_df = _volume_to_df(session, port_name)
    if raw_volume_df.empty:
        return {"error": f"No volume data for {port_name or 'any port'}"}

    volume_df = qmo.load_volume_from_df(raw_volume_df)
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
    for model in [QMOLanes, QMODailyMetrics, QMOShiftSummary, QMOVehicleStage, QMOVehicleLevel]:
        q = session.query(model).filter(model.scenario_id == scenario_id)
        if port_name:
            q = q.filter(model.port_name == port_name)
        q.delete()
    session.commit()

    lanes_count = _save_lanes(session, lanes_df, scenario_id)

    dates = sorted(lanes_df["date"].unique())
    daily_frames = []
    vehicle_stage_count = 0
    vehicle_level_count = 0
    vid_counter = 1

    for date in dates:
        lanes_slice = lanes_df[lanes_df["date"] == date]
        volume_slice = volume_df[volume_df["date"] == date]

        vehicle_stage_df, vid_counter = qmo.generate_vehicle_stage_allocations(
            lanes_slice, volume_slice, vid_counter_start=vid_counter
        )
        if not vehicle_stage_df.empty:
            vehicle_stage_count += _save_vehicle_stage(session, vehicle_stage_df, scenario_id)
            vehicle_df, daily_df = qmo.compute_time_metrics(vehicle_stage_df)
            if not vehicle_df.empty:
                vehicle_level_count += _save_vehicle_level(session, vehicle_df, scenario_id)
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
        "vehicle_stage_rows": vehicle_stage_count,
        "vehicle_level_rows": vehicle_level_count,
        "daily_metrics_rows": daily_count,
        "shift_summary_rows": shift_count,
        "dates_processed": len(dates),
    }


def create_scenario_from_baseline(session: Session) -> Scenario:
    baseline = session.query(Scenario).filter(Scenario.is_baseline == True).first()
    if not baseline:
        raise ValueError("No baseline scenario found")

    new_scenario = Scenario(is_baseline=False)
    session.add(new_scenario)
    session.commit()

    for pc in session.query(PortConfig).filter(PortConfig.scenario_id == baseline.id).all():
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

    for emp in session.query(Employee).filter(Employee.scenario_id == baseline.id).all():
        session.add(Employee(
            scenario_id=new_scenario.id,
            port_name=emp.port_name,
            employee_role=emp.employee_role,
            shift_1=emp.shift_1,
            shift_2=emp.shift_2,
            shift_3=emp.shift_3,
        ))

    session.commit()
    return new_scenario
