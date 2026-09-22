import hashlib
import io
import sys
from pathlib import Path
from types import SimpleNamespace

import pandas as pd
import pytest
from fastapi import FastAPI, Request
from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from app import config
from app.api.router import router
from app.services import scheduled_ingestion as service, data_store
from app.services.producer_contract import PRODUCER_COLUMNS


@pytest.fixture
def api(monkeypatch, tmp_path):
    monkeypatch.setattr(config, "DATA_DIR", tmp_path)
    monkeypatch.setattr(service, "DATA_DIR", tmp_path)
    monkeypatch.setattr(service, "DATABASE_PATH", tmp_path / "test.sqlite3")
    monkeypatch.setattr(data_store, "DATABASE_PATH", tmp_path / "test.sqlite3")
    monkeypatch.setitem(service.CHANNELS, "actuals", ("actuals", tmp_path / "actuals.xlsx", data_store.load_actuals_from_disk))
    app = FastAPI()
    @app.middleware("http")
    async def identity(request: Request, call_next):
        if request.headers.get("test-role"):
            request.state.current_user = SimpleNamespace(role=request.headers["test-role"], port_cd=83)
        return await call_next(request)
    app.include_router(router)
    return TestClient(app)


def upload(api, kind, body, role="admin", checksum=None):
    frame = pd.read_csv(io.BytesIO(body))
    for column in PRODUCER_COLUMNS[kind]:
        if column not in frame:
            frame[column] = None
    body = frame.to_csv(index=False).encode()
    headers = {"test-role": role} if role else {}
    if checksum:
        headers["X-Source-Sha256"] = checksum if checksum == "0" * 64 else hashlib.sha256(body).hexdigest()
    return api.post("/api/ingestion/" + kind, files={"file": ("source.csv", body)}, headers=headers)


@pytest.mark.parametrize("role,expected", [(None, 401), ("port", 403), ("admin", 200)])
def test_write_authorization(api, role, expected):
    response = upload(api, "actuals", b"DATE,PORT_CD,GROUP,VOLUME\n2026-09-20,83,1,5\n", role)
    assert response.status_code == expected


def test_hourly_preserves_hours_and_rejects_wrong_channel(api):
    body = b"DATETIME,PORT_CD,GROUP,VOLUME\n20SEP2026:10:00:00,83,1,4\n20SEP2026:11:00:00,83,1,7\n"
    assert upload(api, "actuals", body).status_code == 400
    assert upload(api, "hourly_actuals", body, checksum="0" * 64).status_code == 400
    for _ in range(2):
        assert upload(api, "hourly_actuals", body, checksum=hashlib.sha256(body).hexdigest()).status_code == 200
    rows = service.records("hourly_actuals", 83, "2026-09-20", "2026-09-20", 0, 10)
    assert [r["ACTUAL"] for r in rows] == [4, 7]
    assert service.status()["latest"]["hourly_actuals"]["total_rows"] == 2


def test_anomaly_missing_future_actual_remains_null(api):
    body = b"DATE,PORT_CODE,GROUP,FORECAST,EXPECTED,ACTUAL,SCENARIO,SEVERITY,ACTION\n2026-09-23,83,1,10,9,,future,high,review\n"
    assert upload(api, "anomaly", body).status_code == 200
    assert service.records("anomaly", 83, "2026-09-23", "2026-09-23", 0, 10)[0]["ACTUAL"] is None
    response = api.get("/api/ingestion-data/anomaly?port_cd=35&date_from=2026-09-23&date_to=2026-09-23", headers={"test-role": "port"})
    assert response.status_code == 403


def test_dashboard_actuals_are_merged_and_visible(api):
    assert upload(api, "actuals", b"DATE,PORT_CD,GROUP,VOLUME\n2026-09-19,83,1,3\n2026-09-20,83,1,5\n").status_code == 200
    assert upload(api, "actuals", b"DATE,PORT_CD,GROUP,VOLUME\n2026-09-20,83,1,8\n").status_code == 200
    assert data_store._actuals_df.ACTUAL.tolist() == [3, 8]
    data_store.initialize_from_database()
    assert data_store._actuals_df.ACTUAL.tolist() == [3, 8]


def test_invalid_hour_does_not_enter_store(tmp_path):
    path = tmp_path / "bad.csv"
    path.write_text("DATETIME,PORT_CD,GROUP,VOLUME\n20SEP2026:10:15:00,83,1,5\n")
    with pytest.raises(ValueError, match="whole-hour"):
        service.parse_supplement(path, "hourly_actuals")


def test_unapproved_columns_are_rejected(api):
    body = b"DATE,PORT_CD,GROUP,VOLUME,UNAPPROVED\n2026-09-20,83,1,5,10\n"
    response = upload(api, "actuals", body)
    assert response.status_code == 400
    assert "Contract review required" in response.json()["detail"]
