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
