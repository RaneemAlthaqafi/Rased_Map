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
    monkeypatch.setenv("RASED_QMO_SEED_DIR", str(missing))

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
        PORT_CD,PORT_NAME,DATE,HOUR,LANE_TYPE,DIRECTION,STAGE,CURRENT_LANES,IDEAL_LANES,Number of Lanes,CURRENT_EMPLOYEES,employees_assigned,IDEAL_EMP_NEEDED,UTILIZATION_PCT,WAIT_P90_MIN,PCT_WITH_WAIT
        31,Al Batha,2026-05-13,9,passenger_car,inbound,Inspection,2,99,4,10,14,99,92,35,45
        31,Al Batha,2026-05-13,9,truck,outbound,Customs,1,99,1,8,8,99,58,12,10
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


def test_qmo_uploaded_lanes_take_priority_over_mounted_exports(monkeypatch, tmp_path):
    mounted_dir = tmp_path / "mounted"
    upload_dir = tmp_path / "uploaded"
    mounted_dir.mkdir()
    upload_dir.mkdir()
    monkeypatch.setenv("RASED_QMO_DATA_DIR", str(mounted_dir))
    monkeypatch.setenv("RASED_QMO_UPLOAD_DIR", str(upload_dir))

    _write(
        mounted_dir / "out_lanes.csv",
        """
        PORT_CODE,PORT_NAME,DATE,HOUR,STAGE,UTILIZATION_PCT,Number of Lanes,employees_assigned
        31,Al Batha,2026-05-13,7,Mounted Plan,50,2,4
        """,
    )
    _write(
        upload_dir / "out_lanes.csv",
        """
        PORT_CODE,PORT_NAME,DATE,HOUR,STAGE,UTILIZATION_PCT,Number of Lanes,employees_assigned
        31,Al Batha,2026-05-13,7,Uploaded Plan,91,6,14
        """,
    )

    board = qmo_store.get_resource_board(port_cd=31, date="2026-05-13")

    assert board["hasQmoData"] is True
    assert board["bottleneckStage"] == "Uploaded Plan"
    assert board["neededLanes"] == 6


def test_qmo_resource_table_reads_out_lanes_by_shift(monkeypatch, tmp_path):
    monkeypatch.setenv("RASED_QMO_DATA_DIR", str(tmp_path))
    _write(
        tmp_path / "out_lanes.csv",
        """
        Port Name,date,shift,hour,Lane Type,Journey Direction,Stage in correct order,ideal_lanes,Number of Lanes,ideal_emp_needed,employees_assigned,available_manpower,utilization_pct,status
        Al Batha,2026-05-13,1,8,Passenger Vehicles,Arrival,X-ray,99,4,99,9,13,72,ok
        Al Batha,2026-05-13,1,13,Passenger Vehicles,Arrival,X-ray,99,6,99,14,13,91,critical
        Al Batha,2026-05-13,2,17,Passenger Vehicles,Arrival,X-ray,99,5,99,12,13,81,warning
        Al Batha,2026-05-13,1,10,Passenger Vehicles,Arrival,Passport Registration,99,7,99,15,13,91,critical
        Al Batha,2026-05-13,1,11,Passenger Vehicles,Arrival,Insurance,99,8,99,16,13,91,critical
        Al Batha,2026-05-13,3,23,Trucks,Departure,Vehicle Registration,99,2,99,5,8,51,ok
        """,
    )

    table = qmo_store.get_resource_table(port_cd=31, date="2026-05-13")

    assert table["hasQmoData"] is True
    assert table["portName"] == "Al Batha"
    assert len(table["rows"]) == 6

    def find_row(procedure: str, hour: int) -> dict:
        return next(row for row in table["rows"] if row["procedure"] == procedure and row["hour"] == hour)

    first = find_row("X-ray", 8)
    assert first["direction"] == "Arrival"
    assert first["hour"] == 8
    assert first["shifts"][0]["hour"] == 8
    assert first["shifts"][0]["recommendedLanes"] == 4
    assert first["shifts"][0]["recommendedEmployees"] == 9

    second = find_row("X-ray", 13)
    assert second["hour"] == 13
    assert second["shifts"][0]["recommendedLanes"] == 6
    assert second["shifts"][0]["recommendedEmployees"] == 14

    third = find_row("X-ray", 17)
    assert third["hour"] == 17
    assert third["shifts"][1]["recommendedLanes"] == 5
    assert third["shifts"][1]["recommendedEmployees"] == 12

    passport = find_row("Passport Registration", 10)
    assert passport["shifts"][0]["recommendedLanes"] is None
    assert passport["shifts"][0]["recommendedEmployees"] is None
    assert passport["shifts"][0]["status"] == "not_applicable"

    insurance = find_row("Insurance", 11)
    assert insurance["shifts"][0]["recommendedLanes"] is None
    assert insurance["shifts"][0]["recommendedEmployees"] is None
    assert insurance["shifts"][0]["status"] == "not_applicable"


def test_qmo_lanes_upload_endpoint_publishes_csv(monkeypatch, tmp_path):
    monkeypatch.setenv("RASED_QMO_DATA_DIR", str(tmp_path))
    app = FastAPI()
    app.include_router(router)
    client = TestClient(app)
    csv_body = (
        "PORT_CD,PORT_NAME,DATE,HOUR,SHIFT,LANE_TYPE,JOURNEY_DIRECTION,"
        "STAGE_IN_CORRECT_ORDER,Number of Lanes,employees_assigned,UTILIZATION_PCT\n"
        "31,Al Batha,2026-05-13,8,1,Passenger Vehicles,Arrival,X-ray,4,9,70\n"
    )

    response = client.post(
        "/api/upload/qmo-lanes",
        files={"file": ("out_lanes.csv", csv_body.encode("utf-8"), "text/csv")},
    )

    assert response.status_code == 200
    payload = response.json()
    assert payload["rows_parsed"] == 1
    assert payload["ports_found"] == 1
    assert (tmp_path / "out_lanes.csv").exists()

    table_response = client.get("/api/qmo/resource-table?port_cd=31&date=2026-05-13")
    assert table_response.status_code == 200
    table = table_response.json()
    assert table["hasQmoData"] is True
    assert table["rows"][0]["shifts"][0]["recommendedLanes"] == 4


def test_qmo_assistant_answers_with_selected_port_evidence(monkeypatch, tmp_path):
    monkeypatch.setenv("RASED_QMO_DATA_DIR", str(tmp_path))
    _write(
        tmp_path / "out_lanes.csv",
        """
        PORT_CD,PORT_NAME,DATE,HOUR,SHIFT,LANE_TYPE,JOURNEY_DIRECTION,STAGE_IN_CORRECT_ORDER,CURRENT_LANES,Number of Lanes,CURRENT_EMPLOYEES,employees_assigned,STATUS
        31,Al Batha,2026-05-13,8,1,Passenger Vehicles,Arrival,X-ray,2,4,8,11,Critical
        83,Causeway,2026-05-13,8,1,Passenger Vehicles,Arrival,X-ray,1,8,2,20,Critical
        """,
    )
    app = FastAPI()
    app.include_router(router)
    client = TestClient(app)

    response = client.post(
        "/api/qmo/assistant",
        json={
            "selected_port_code": 31,
            "date": "2026-05-13",
            "message": "كم مسار إضافي نحتاج؟",
        },
    )

    assert response.status_code == 200
    payload = response.json()
    assert payload["usedNumbers"] is True
    assert payload["portCode"] == 31
    assert "2" in payload["answer"]
    assert payload["evidence"]
    assert {row["portCode"] for row in payload["evidence"]} == {31}


def test_qmo_assistant_understands_freeform_resource_questions(monkeypatch, tmp_path):
    monkeypatch.setenv("RASED_QMO_DATA_DIR", str(tmp_path))
    _write(
        tmp_path / "out_lanes.csv",
        """
        PORT_CD,PORT_NAME,DATE,HOUR,SHIFT,LANE_TYPE,JOURNEY_DIRECTION,STAGE_IN_CORRECT_ORDER,CURRENT_LANES,Number of Lanes,CURRENT_EMPLOYEES,employees_assigned,STATUS
        31,Al Batha,2026-05-13,8,1,Passenger Vehicles,Arrival,X-ray,2,5,8,16,Critical
        31,Al Batha,2026-05-13,16,2,Trucks,Departure,Inspection,3,3,9,10,Warning
        83,Causeway,2026-05-13,8,1,Passenger Vehicles,Arrival,X-ray,1,8,2,20,Critical
        """,
    )
    app = FastAPI()
    app.include_router(router)
    client = TestClient(app)

    problem = client.post(
        "/api/qmo/assistant",
        json={
            "selected_port_code": 31,
            "date": "2026-05-13",
            "message": "وين المشكلة؟",
        },
    )
    help_response = client.post(
        "/api/qmo/assistant",
        json={
            "selected_port_code": 31,
            "date": "2026-05-13",
            "message": "وش تقدر تسوي؟",
        },
    )
    casual_responses = [
        client.post(
            "/api/qmo/assistant",
            json={
                "selected_port_code": 31,
                "date": "2026-05-13",
                "message": message,
            },
        )
        for message in ("السلام عليكم", "كيفك؟", "شكرا", "وش اسمك؟", "تمام")
    ]

    assert problem.status_code == 200
    problem_payload = problem.json()
    assert problem_payload["refused"] is False
    assert problem_payload["usedNumbers"] is True
    assert problem_payload["evidence"]
    assert {row["portCode"] for row in problem_payload["evidence"]} == {31}

    assert help_response.status_code == 200
    help_payload = help_response.json()
    assert help_payload["refused"] is False
    assert help_payload["usedNumbers"] is False
    assert help_payload["evidence"] == []

    for casual in casual_responses:
        assert casual.status_code == 200
        casual_payload = casual.json()
        assert casual_payload["refused"] is False
        assert casual_payload["usedNumbers"] is False
        assert casual_payload["evidence"] == []


def test_qmo_assistant_rejects_other_port_mentions(monkeypatch, tmp_path):
    monkeypatch.setenv("RASED_QMO_DATA_DIR", str(tmp_path))
    _write(
        tmp_path / "out_lanes.csv",
        """
        PORT_CD,PORT_NAME,DATE,HOUR,SHIFT,STAGE,CURRENT_LANES,Number of Lanes,CURRENT_EMPLOYEES,employees_assigned
        31,Al Batha,2026-05-13,8,1,Passport,2,4,8,11
        83,King Fahd Causeway,2026-05-13,8,1,Passport,1,8,2,20
        """,
    )
    app = FastAPI()
    app.include_router(router)
    client = TestClient(app)

    response = client.post(
        "/api/qmo/assistant",
        json={
            "selected_port_code": 31,
            "date": "2026-05-13",
            "message": "وش حالة جسر الملك فهد؟",
        },
    )

    assert response.status_code == 200
    payload = response.json()
    assert payload["refused"] is True
    assert payload["answer"] == "أنا حاليا مرتبط بمنفذ البطحاء. اختر المنفذ الآخر عشان أجاوب عليه."
    assert payload["evidence"] == []


def test_qmo_assistant_refuses_out_of_scope_and_requires_port(monkeypatch, tmp_path):
    monkeypatch.setenv("RASED_QMO_DATA_DIR", str(tmp_path))
    _write(
        tmp_path / "out_lanes.csv",
        """
        PORT_CD,PORT_NAME,DATE,HOUR,SHIFT,STAGE,CURRENT_LANES,Number of Lanes,CURRENT_EMPLOYEES,employees_assigned
        31,Al Batha,2026-05-13,8,1,Passport,2,4,8,11
        """,
    )
    app = FastAPI()
    app.include_router(router)
    client = TestClient(app)

    refused = client.post(
        "/api/qmo/assistant",
        json={
            "selected_port_code": 31,
            "date": "2026-05-13",
            "message": "وش الطقس اليوم؟",
        },
    )
    missing_port = client.post(
        "/api/qmo/assistant",
        json={"date": "2026-05-13", "message": "وش حالة الموارد؟"},
    )

    assert refused.status_code == 200
    assert refused.json()["refused"] is True
    assert refused.json()["evidence"] == []
    assert missing_port.status_code == 422
