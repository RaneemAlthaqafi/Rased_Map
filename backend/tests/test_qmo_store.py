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
        tmp_path / "out_lanes.csv",
        """
        PORT_CD,PORT_NAME,DATE,HOUR,LANE_TYPE,DIRECTION,STAGE,CURRENT_LANES,IDEAL_LANES,EMPLOYEES_ASSIGNED,IDEAL_EMP_NEEDED,UTILIZATION_PCT,WAIT_P90_MIN,PCT_WITH_WAIT
        31,Al Batha,2026-05-13,9,passenger_car,inbound,Inspection,2,4,10,14,92,35,45
        31,Al Batha,2026-05-13,9,truck,outbound,Customs,1,1,8,8,58,12,10
        """,
    )

    board = qmo_store.get_resource_board(port_cd=31, date="2026-05-13")

    assert board["hasQmoData"] is True
    assert board["portName"] == "Al Batha"
    assert board["readinessScore"] == 39.2
    assert board["riskLevel"] == "high"
    assert board["peakHour"] == 9
    assert board["peakLaneType"] == "passenger_car"
    assert board["peakDirection"] == "inbound"
    assert board["bottleneckStage"] == "Inspection"
    assert board["currentLanes"] == 3
    assert board["neededLanes"] == 5
    assert board["extraLanes"] == 2
    assert board["currentEmployees"] == 18
    assert board["neededEmployees"] == 22
    assert board["extraEmployees"] == 4
    assert board["utilizationPct"] == 92
    assert board["waitP90Min"] == 35
    assert board["pctWithWait"] == 45
    assert board["shiftSummary"] == []
    assert board["stagePipeline"][0]["stageName"] == "Inspection"
    assert board["topRecommendations"] == []


def test_qmo_resource_board_filters_by_port(monkeypatch, tmp_path):
    monkeypatch.setenv("RASED_QMO_DATA_DIR", str(tmp_path))
    _write(
        tmp_path / "out_lanes.csv",
        """
        PORT_CD,PORT_NAME,DATE,HOUR,STAGE,UTILIZATION_PCT,STATUS
        31,Al Batha,2026-05-13,10,Inspection,48,low
        83,Causeway,2026-05-13,12,Inspection,94,critical
        """,
    )

    board = qmo_store.get_resource_board(port_cd=83, date="2026-05-13")

    assert board["hasQmoData"] is True
    assert board["portName"] == "Causeway"
    assert board["utilizationPct"] == 94
    assert board["riskLevel"] == "high"


def test_qmo_resource_board_matches_port_name_and_latest_available_date(monkeypatch, tmp_path):
    monkeypatch.setenv("RASED_QMO_DATA_DIR", str(tmp_path))
    _write(
        tmp_path / "out_lanes.csv",
        """
        Port Name,date,hour,Stage in correct order,utilization_pct
        Al Batha,2026-05-12,8,Inspection,88
        King Fahd Causeway,2026-05-12,9,Inspection,97
        """,
    )

    board = qmo_store.get_resource_board(port_cd=31, date="2026-05-13")

    assert board["hasQmoData"] is True
    assert board["portName"] == "Al Batha"
    assert board["utilizationPct"] == 88


def test_qmo_endpoint_works_with_sample_files(monkeypatch, tmp_path):
    monkeypatch.setenv("RASED_QMO_DATA_DIR", str(tmp_path))
    _write(
        tmp_path / "out_lanes.csv",
        """
        PORT_CODE,PORT_NAME,DATE,HOUR,STAGE,UTILIZATION_PCT,STATUS
        31,Al Batha,2026-05-13,7,Inspection,62,green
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
