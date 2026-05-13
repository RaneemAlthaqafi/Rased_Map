from __future__ import annotations

import sys
from pathlib import Path

from fastapi import FastAPI
from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from app.api.router import router  # noqa: E402
from app.services import qmo_store  # noqa: E402


def _write(path: Path, content: str) -> None:
    path.write_text(content.strip() + "\n", encoding="utf-8")


def test_qmo_resource_board_missing_dir_is_empty(monkeypatch, tmp_path):
    missing = tmp_path / "does-not-exist"
    monkeypatch.setenv("RASED_QMO_DATA_DIR", str(missing))

    board = qmo_store.get_resource_board(port_cd=31, date="2026-05-13")

    assert board["hasQmoData"] is False
    assert board["riskLevel"] == "unknown"
    assert board["shiftSummary"] == []
    assert board["stagePipeline"] == []
    assert board["topRecommendations"] == []
    assert board["sourceFreshness"]["out_lanes.csv"] is None

    app = FastAPI()
    app.include_router(router)
    response = TestClient(app).get("/api/qmo/resource-board?port_cd=31&date=2026-05-13")
    assert response.status_code == 200
    assert response.json()["hasQmoData"] is False


def test_qmo_resource_board_sample_files(monkeypatch, tmp_path):
    monkeypatch.setenv("RASED_QMO_DATA_DIR", str(tmp_path))
    _write(
        tmp_path / "out_daily_metrics.csv",
        """
        PORT_CD,PORT_NAME,DATE,READINESS_SCORE,RISK_LEVEL,PEAK_HOUR,BOTTLENECK_STAGE,BOTTLENECK_TYPE,CURRENT_LANES,NEEDED_LANES,CURRENT_EMPLOYEES,NEEDED_EMPLOYEES,UTILIZATION_PCT,WAIT_P90_MIN,PCT_WITH_WAIT
        31,Al Batha,2026-05-13,68,medium,9,Inspection,staff,4,6,18,22,0.84,32,41
        """,
    )
    _write(
        tmp_path / "out_lanes.csv",
        """
        PORT_CD,DATE,HOUR,LANE_TYPE,DIRECTION,STAGE,CURRENT_LANES,NEEDED_LANES,UTILIZATION_PCT,WAIT_P90_MIN
        31,2026-05-13,9,passenger_car,inbound,Inspection,2,4,92,35
        31,2026-05-13,9,truck,outbound,Customs,1,1,58,12
        """,
    )
    _write(
        tmp_path / "out_shift_summary.csv",
        """
        PORT_CD,DATE,SHIFT_ID,SHIFT_NAME,START_TIME,END_TIME,TOTAL_EMPLOYEES,ACTIVE_LANES,CHECKPOINT_ALLOCATION,XRAY_ALLOCATION,UTILIZATION_PCT,STATUS
        31,2026-05-13,A,Morning,06:00,14:00,12,3,8,2,81,amber
        """,
    )
    _write(
        tmp_path / "recommend_wait_summary.csv",
        """
        PORT_CD,DATE,STAGE,WAIT_P90_MIN,PCT_WITH_WAIT
        31,2026-05-13,Inspection,36,45
        """,
    )
    _write(
        tmp_path / "recommendations.csv",
        """
        PORT_CD,DATE,TITLE,ACTION,PRIORITY,STAGE,LANE_TYPE,DIRECTION,EXTRA_LANES,EXTRA_EMPLOYEES
        31,2026-05-13,Open passenger overflow,Open two overflow lanes,high,Inspection,passenger_car,inbound,2,4
        """,
    )

    board = qmo_store.get_resource_board(port_cd=31, date="2026-05-13")

    assert board["hasQmoData"] is True
    assert board["portName"] == "Al Batha"
    assert board["readinessScore"] == 68
    assert board["riskLevel"] == "high"
    assert board["peakHour"] == 9
    assert board["peakLaneType"] == "passenger_car"
    assert board["peakDirection"] == "inbound"
    assert board["bottleneckStage"] == "Inspection"
    assert board["currentLanes"] == 4
    assert board["neededLanes"] == 6
    assert board["extraLanes"] == 2
    assert board["currentEmployees"] == 18
    assert board["neededEmployees"] == 22
    assert board["extraEmployees"] == 4
    assert board["utilizationPct"] == 84
    assert board["waitP90Min"] == 36
    assert board["pctWithWait"] == 45
    assert board["shiftSummary"][0]["statusColor"] == "amber"
    assert board["stagePipeline"][0]["stageName"] == "Inspection"
    assert board["topRecommendations"][0]["riskLevel"] == "high"


def test_qmo_resource_board_filters_by_port(monkeypatch, tmp_path):
    monkeypatch.setenv("RASED_QMO_DATA_DIR", str(tmp_path))
    _write(
        tmp_path / "out_daily_metrics.csv",
        """
        PORT_CD,PORT_NAME,DATE,READINESS_SCORE,RISK_LEVEL
        31,Al Batha,2026-05-13,91,low
        83,Causeway,2026-05-13,44,high
        """,
    )

    board = qmo_store.get_resource_board(port_cd=83, date="2026-05-13")

    assert board["hasQmoData"] is True
    assert board["portName"] == "Causeway"
    assert board["readinessScore"] == 44
    assert board["riskLevel"] == "high"


def test_qmo_resource_board_matches_port_name_and_latest_available_date(monkeypatch, tmp_path):
    monkeypatch.setenv("RASED_QMO_DATA_DIR", str(tmp_path))
    _write(
        tmp_path / "out_daily_metrics.csv",
        """
        Port Name,date,READINESS_SCORE,RISK_LEVEL,UTILIZATION_PCT
        Al Batha,2026-05-12,72,medium,88
        King Fahd Causeway,2026-05-12,41,high,97
        """,
    )

    board = qmo_store.get_resource_board(port_cd=31, date="2026-05-13")

    assert board["hasQmoData"] is True
    assert board["portName"] == "Al Batha"
    assert board["readinessScore"] == 72
    assert board["utilizationPct"] == 88


def test_qmo_endpoint_works_with_sample_files(monkeypatch, tmp_path):
    monkeypatch.setenv("RASED_QMO_DATA_DIR", str(tmp_path))
    _write(
        tmp_path / "out_daily_metrics.csv",
        """
        PORT_CODE,PORT_NAME,DATE,READINESS_SCORE,RISK_LEVEL,UTILIZATION_PCT
        31,Al Batha,2026-05-13,95,green,62
        """,
    )
    app = FastAPI()
    app.include_router(router)
    client = TestClient(app)

    response = client.get("/api/qmo/resource-board?port_cd=31&date=2026-05-13")

    assert response.status_code == 200
    payload = response.json()
    assert payload["hasQmoData"] is True
    assert payload["portName"] == "Al Batha"
    assert payload["riskLevel"] == "low"
