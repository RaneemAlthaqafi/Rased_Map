from pathlib import Path

import pandas as pd

from app.services.qmo import qmo_real_config as qmo


CONFIG_PATH = Path(__file__).parents[1] / "app" / "services" / "qmo" / "config" / "config.json"


def _lane_row(*, hour: int, stage: str, role: str = "Inspector") -> dict:
    return {
        qmo.PORT_COL: "Test Port",
        qmo.LANE_TYPE_COL: "Passenger",
        qmo.DIRECTION_COL: "Arrival",
        "Type/Track": "Common",
        qmo.STAGE_COL: stage,
        "date": "2026-03-18",
        "shift": "Shift 1",
        "hour": hour,
        "ideal_lanes_uncapped": 2,
        "ideal_lanes": 2,
        "available_lanes": 4,
        qmo.LANES_COL: 2,
        qmo.EMP_ROLE_COL: role,
        "ideal_emp_needed": 2,
        "employees_assigned": 2,
        "available_manpower": 5,
        "utilization_pct": 50,
    }


def test_shift_summary_uses_concurrent_peak_instead_of_summing_hours():
    qmo.load_config(str(CONFIG_PATH))
    rows = [_lane_row(hour=hour, stage="Registration") for hour in range(7, 15)]

    summary = qmo.compute_shift_summary(pd.DataFrame(rows)).iloc[0]

    assert summary["required_lanes"] == 2
    assert summary["available_lanes"] == 4
    assert summary[qmo.LANES_COL] == 2
    assert summary["required_staff"] == 2
    assert summary["available_staff"] == 5
    assert summary["staff_gap"] == 0


def test_shift_summary_counts_parallel_stages_once_and_staff_pool_once():
    qmo.load_config(str(CONFIG_PATH))
    rows = []
    for hour in range(7, 15):
        rows.append(_lane_row(hour=hour, stage="Registration"))
        rows.append(_lane_row(hour=hour, stage="Inspection"))

    summary = qmo.compute_shift_summary(pd.DataFrame(rows)).iloc[0]

    assert summary["required_lanes"] == 4
    assert summary["available_lanes"] == 8
    assert summary["required_staff"] == 4
    assert summary["available_staff"] == 5


def test_shift_summary_reports_bottleneck_without_presenting_pool_sum_as_port_lanes():
    qmo.load_config(str(CONFIG_PATH))
    registration = _lane_row(hour=7, stage="Registration")
    inspection = _lane_row(hour=7, stage="Manual Inspection")
    inspection["ideal_lanes_uncapped"] = 7
    inspection["available_lanes"] = 4

    summary = qmo.compute_shift_summary(
        pd.DataFrame([registration, inspection])
    ).iloc[0]

    assert summary["capacity_issue_count"] == 1
    assert summary["bottleneck_stage"] == "Manual Inspection"
    assert summary["bottleneck_required_lanes"] == 7
    assert summary["bottleneck_available_lanes"] == 4
    assert summary["bottleneck_lane_gap"] == 3


def test_shift_summary_does_not_net_shortages_between_employee_roles():
    qmo.load_config(str(CONFIG_PATH))
    inspector = _lane_row(hour=7, stage="Inspection", role="Inspector")
    inspector["ideal_emp_needed"] = 6
    inspector["available_manpower"] = 2
    xray = _lane_row(hour=7, stage="X-ray", role="Xray Specialist")
    xray["ideal_emp_needed"] = 1
    xray["available_manpower"] = 5

    summary = qmo.compute_shift_summary(pd.DataFrame([inspector, xray])).iloc[0]

    assert summary["required_staff"] == 7
    assert summary["available_staff"] == 7
    assert summary["staff_gap"] == 4
    assert summary["staff_issue_count"] == 1
    assert summary["bottleneck_role"] == "Inspector"
    assert summary["bottleneck_staff_gap"] == 4


def test_stage_percentage_accepts_whole_percent_without_multiplying_volume():
    qmo.load_config(str(CONFIG_PATH))
    port_df = pd.DataFrame([{
        qmo.PORT_COL: "Test Port",
        qmo.LANE_TYPE_COL: "Passenger",
        qmo.DIRECTION_COL: "Arrival",
        "Type/Track": "Common",
        qmo.STAGE_COL: "Registration",
        qmo.PCT_COL: 100,
        qmo.LANES_COL: 4,
        qmo.PROCESS_TIME_COL: 60,
        qmo.WAIT_TIME_COL: 1,
        qmo.LANES_PER_EMP: 1,
        qmo.EMP_ROLE_COL: "Inspector",
    }])
    employee_df = pd.DataFrame([{
        qmo.PORT_COL: "Test Port",
        qmo.LANE_TYPE_COL: "Passenger",
        qmo.EMP_ROLE_COL: "Inspector",
        "shift": "Shift 1",
        "count": 5,
    }])
    volume_df = pd.DataFrame([{
        "port": "Test Port",
        "port_type": "Passenger",
        "direction": "Arrival",
        "Type/Track": "Common",
        "date": "2026-03-18",
        "shift": "Shift 1",
        "hour": 7,
        "is_weekend": False,
        "volume": 120,
    }])

    result = qmo.compute_lanes_and_manpower(port_df, employee_df, volume_df).iloc[0]

    assert result["stage_volume"] == 120
    assert result["ideal_lanes_uncapped"] == 2


def test_string_nan_role_does_not_create_a_fake_staff_shortage():
    qmo.load_config(str(CONFIG_PATH))
    rows = [_lane_row(hour=7, stage="Passport", role="nan")]

    summary = qmo.compute_shift_summary(pd.DataFrame(rows)).iloc[0]

    assert summary["required_staff"] == 0
    assert summary["available_staff"] == 0
    assert summary["staff_gap"] == 0
