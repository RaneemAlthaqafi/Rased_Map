"""Manual admin uploads share the scheduled channel logic: auto-detected
channel, history-preserving merge, archived sources, last-good file kept."""
from __future__ import annotations

import sys
from pathlib import Path

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from app import config  # noqa: E402
from app.api.router import router  # noqa: E402
from app.services import data_store, scheduled_ingestion as service  # noqa: E402


def _actuals_csv(volume: int = 100, date: str = "2026-05-01") -> bytes:
    return (
        "SERIES,PORT_NAME,PORT_CD,GROUP,SEGMENT,ARRIVAL,DEPARTURE,LATITUDE,LONGITUDE,DATE,VOLUME\n"
        f"S1,Port,31,1,passengers,A,D,24.1,46.1,{date},{volume}\n"
    ).encode("utf-8")


def _hourly_forecast_csv() -> bytes:
    return (
        "PORT_CD,DDATE,HHOUR,GGROUP,FF,RATIO,total_PREDICT,PREDICT,TRAN_TYPE_NAME\n"
        "31,2026-05-01,5,1,240,0.1,24,24,Regular\n"
    ).encode("utf-8")


def _hourly_actuals_csv() -> bytes:
    return (
        "DATETIME,PORT_NAME,PORT_CD,GROUP,VOLUME\n"
        "01MAY2026:10:00:00,Port,31,1,4\n01MAY2026:11:00:00,Port,31,1,7\n"
    ).encode("utf-8")


def _anomaly_csv() -> bytes:
    return (
        "DATE,PORT_CODE,GROUP,FORECAST,EXPECTED,ACTUAL,SCENARIO,SEVERITY,ACTION\n"
        "2026-05-02,31,1,10,9,,future,high,review\n"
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


@pytest.fixture
def api(monkeypatch, tmp_path):
    monkeypatch.setattr(config, "DATA_DIR", tmp_path)
    monkeypatch.setattr(service, "DATA_DIR", tmp_path)
    monkeypatch.setattr(service, "DATABASE_PATH", tmp_path / "history.sqlite3")
    monkeypatch.setattr(data_store, "DATABASE_PATH", tmp_path / "history.sqlite3")
    for kind, (schema, base, loader) in list(service.CHANNELS.items()):
        monkeypatch.setitem(service.CHANNELS, kind, (schema, tmp_path / base.name, loader))
    for attr in ("_df", "_actuals_df", "_aligned_df", "_events_df"):
        monkeypatch.setattr(data_store, attr, None)
    app = FastAPI()
    app.include_router(router)
    return TestClient(app)


def post(api, endpoint, name, body):
    return api.post(endpoint, files={"file": (name, body, "text/csv")})


def test_wrong_slot_stores_in_detected_channel_and_keeps_last_good_file(api, tmp_path):
    good = _actuals_csv(100)
    assert post(api, "/api/upload/actuals", "actuals.csv", good).status_code == 200
    actuals_file = tmp_path / "actuals.csv"
    assert actuals_file.read_bytes() == good

    # An hourly forecast dropped in the actuals slot lands in the forecast channel.
    response = post(api, "/api/upload/actuals", "hourly.csv", _hourly_forecast_csv())
    assert response.status_code == 200, response.text
    assert response.json()["dataset"] == "forecast"
    assert "instead of 'actuals'" in response.json()["note"]
    assert actuals_file.read_bytes() == good
    assert (tmp_path / "traffic_data.csv").exists()
    assert data_store._actuals_df.ACTUAL.tolist() == [100]


def test_hourly_actuals_in_daily_slot_keeps_daily_untouched(api, tmp_path):
    assert post(api, "/api/upload/actuals", "daily.csv", _actuals_csv(100)).status_code == 200
    response = post(api, "/api/upload/actuals", "table_PORT_VOLUME_HOURLY_V2.csv", _hourly_actuals_csv())
    assert response.status_code == 200, response.text
    assert response.json() == {"status": "ok", "dataset": "hourly_actuals", "rows": 2,
                               "note": "File recognised as 'hourly_actuals' and stored in that channel instead of 'actuals'."}
    assert data_store._actuals_df.ACTUAL.tolist() == [100]
    hours = service.records("hourly_actuals", 31, "2026-05-01", "2026-05-01", 0, 10)
    assert [row["ACTUAL"] for row in hours] == [4, 7]


def test_auto_upload_detects_every_channel_and_merges_history(api, tmp_path):
    for name, body, kind in [
        ("table_PORT_VOLUME_DAILY_V2_updated.csv", _actuals_csv(100), "actuals"),
        ("table_PORT_VOLUME_HOURLY_V2.csv", _hourly_actuals_csv(), "hourly_actuals"),
        ("FORECASTING_RASID_All_Predictions.csv", _aligned_csv(), "aligned"),
        ("final_hourly_forecast_ALIGNED.csv", _hourly_forecast_csv(), "forecast"),
        ("rasid_anomaly_actions.csv", _anomaly_csv(), "anomaly"),
        ("events_AR_En_updated_rasid_updated_20260826.csv", _events_csv(), "events"),
    ]:
        response = post(api, "/api/upload/auto", name, body)
        assert response.status_code == 200, (name, response.text)
        assert response.json()["dataset"] == kind
    # A second actuals upload updates the matching day and keeps the other.
    assert post(api, "/api/upload/auto", "daily.csv", _actuals_csv(250, "2026-05-02")).status_code == 200
    assert post(api, "/api/upload/auto", "daily.csv", _actuals_csv(120, "2026-05-01")).status_code == 200
    assert data_store._actuals_df.sort_values("DATE_STR").ACTUAL.tolist() == [120, 250]
    assert set(service.status()["latest"]) == {"actuals", "hourly_actuals", "aligned", "forecast", "anomaly", "events"}
    assert sorted(p.name for p in (tmp_path / "upload-history").iterdir()) == ["actuals", "aligned", "anomaly", "events", "forecast", "hourly_actuals", "legacy"]


def test_unrecognised_file_is_rejected_without_touching_data(api, tmp_path):
    good = _actuals_csv(100)
    assert post(api, "/api/upload/actuals", "actuals.csv", good).status_code == 200
    junk = b"foo,bar\n1,2\n"
    slot = post(api, "/api/upload/actuals", "junk.csv", junk)
    assert slot.status_code == 400 and "missing required columns" in slot.json()["detail"]
    auto = post(api, "/api/upload/auto", "junk.csv", junk)
    assert auto.status_code == 400 and "Unrecognised file" in auto.json()["detail"]
    assert (tmp_path / "actuals.csv").read_bytes() == good
    assert data_store._actuals_df.ACTUAL.tolist() == [100]
    assert not any(p.name.startswith(".upload-") for p in tmp_path.iterdir())


def test_slot_uploads_still_work_for_matching_files(api, tmp_path):
    for endpoint, name, body, published in [
        ("/api/upload", "hourly.csv", _hourly_forecast_csv(), "traffic_data.csv"),
        ("/api/upload/aligned", "aligned.csv", _aligned_csv(), "aligned_forecast.csv"),
        ("/api/upload/events", "events.csv", _events_csv(), "events.csv"),
    ]:
        response = post(api, endpoint, name, body)
        assert response.status_code == 200, (endpoint, response.text)
        assert "dataset" not in response.json()
        assert (tmp_path / published).read_bytes() == body
