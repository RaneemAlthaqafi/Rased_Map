from __future__ import annotations

import sys
from pathlib import Path

from fastapi import FastAPI
from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from app.api import router as router_module  # noqa: E402
from app.api.router import router  # noqa: E402


def _actuals_csv(volume: int = 100) -> bytes:
    return (
        "SERIES,PORT_NAME,PORT_CD,GROUP,SEGMENT,ARRIVAL,DEPARTURE,LATITUDE,LONGITUDE,DATE,VOLUME\n"
        f"S1,Port,31,1,passengers,A,D,24.1,46.1,2026-05-01,{volume}\n"
    ).encode("utf-8")


def _hourly_csv() -> bytes:
    return (
        "PORT_CD,DDATE,HHOUR,GGROUP,FF,RATIO,total_PREDICT,PREDICT,TRAN_TYPE_NAME\n"
        "31,2026-05-01,5,1,240,0.1,24,24,Regular\n"
    ).encode("utf-8")


def _aligned_csv() -> bytes:
    return (
        "DATE,PORT_CODE,GROUP,SOURCE,CFE_UPPER,CFE_LOWER,PROD_BEST_FORECAST\n"
        "2026-05-01,31,1,PASSENGER,120,80,100\n"
    ).encode("utf-8")


def _events_csv() -> bytes:
    return (
        "Date,Day,Country,Event_Type,Event_Behavior,Event_Name,Day_Number,Event_Category_New\n"
        "2026-05-01,Friday,KSA,Major,Recurring,Holiday,1,Public\n"
    ).encode("utf-8")


def test_wrong_schema_upload_does_not_overwrite_last_good_file(monkeypatch, tmp_path):
    app = FastAPI()
    app.include_router(router)
    client = TestClient(app)

    actuals_base = tmp_path / "actuals.xlsx"
    monkeypatch.setattr(router_module, "ACTUALS_PATH", actuals_base)

    good = _actuals_csv(100)
    response = client.post(
        "/api/upload/actuals",
        files={"file": ("actuals.csv", good, "text/csv")},
    )
    assert response.status_code == 200
    final_path = actuals_base.with_suffix(".csv")
    assert final_path.read_bytes() == good

    bad_response = client.post(
        "/api/upload/actuals",
        files={"file": ("hourly.csv", _hourly_csv(), "text/csv")},
    )
    assert bad_response.status_code == 400
    assert final_path.read_bytes() == good


def test_shared_upload_safety_covers_all_channels(monkeypatch, tmp_path):
    app = FastAPI()
    app.include_router(router)
    client = TestClient(app)

    cases = [
        ("EXCEL_PATH", tmp_path / "traffic_data.xlsx", "/api/upload", "hourly.csv", _hourly_csv(), "actuals.csv", _actuals_csv()),
        ("ALIGNED_PATH", tmp_path / "aligned_forecast.xlsx", "/api/upload/aligned", "aligned.csv", _aligned_csv(), "hourly.csv", _hourly_csv()),
        ("EVENTS_PATH", tmp_path / "events.xlsx", "/api/upload/events", "events.csv", _events_csv(), "hourly.csv", _hourly_csv()),
    ]

    for attr, base_path, endpoint, good_name, good_bytes, bad_name, bad_bytes in cases:
        monkeypatch.setattr(router_module, attr, base_path)
        response = client.post(endpoint, files={"file": (good_name, good_bytes, "text/csv")})
        assert response.status_code == 200
        final_path = base_path.with_suffix(".csv")
        assert final_path.read_bytes() == good_bytes

        bad_response = client.post(endpoint, files={"file": (bad_name, bad_bytes, "text/csv")})
        assert bad_response.status_code == 400
        assert final_path.read_bytes() == good_bytes
