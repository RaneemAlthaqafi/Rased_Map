from __future__ import annotations

import sys
import time
from pathlib import Path

from fastapi import FastAPI
from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from app.api import router as router_module  # noqa: E402
from app.api.router import router  # noqa: E402


def _client() -> TestClient:
    app = FastAPI()
    app.include_router(router)
    return TestClient(app)


def test_data_status_is_public_and_reports_channels():
    """/api/data-status needs no auth and lists every data channel."""
    resp = _client().get("/api/data-status")
    assert resp.status_code == 200
    body = resp.json()
    assert body["status"] == "ok"
    assert "data_version" in body and len(body["data_version"]) == 16
    assert "server_time" in body
    assert set(body["channels"]) == {
        "predictions",
        "actuals",
        "aligned",
        "events",
        "qmo_lanes",
    }
    for name in ("predictions", "actuals", "aligned", "events"):
        ch = body["channels"][name]
        assert set(ch) >= {"loaded", "rows", "last_modified", "source"}


def test_data_status_reports_file_mtime_and_version_changes(monkeypatch, tmp_path):
    """last_modified reflects the on-disk file; data_version moves when it changes."""
    predictions_base = tmp_path / "traffic_data.xlsx"
    csv_path = predictions_base.with_suffix(".csv")
    csv_path.write_text("PORT_CD\n31\n", encoding="utf-8")
    monkeypatch.setattr(router_module, "EXCEL_PATH", predictions_base)

    client = _client()
    first = client.get("/api/data-status").json()
    pred = first["channels"]["predictions"]
    assert pred["last_modified"] is not None
    assert pred["source"] == "traffic_data.csv"
    version_before = first["data_version"]

    # Rewrite the file with a newer mtime; the fingerprint (and version) must move.
    time.sleep(1.1)
    csv_path.write_text("PORT_CD\n31\n44\n", encoding="utf-8")

    second = client.get("/api/data-status").json()
    assert second["data_version"] != version_before
    assert second["channels"]["predictions"]["last_modified"] != pred["last_modified"]


def test_data_status_is_exempt_from_auth_middleware():
    """The full app (WITH the auth middleware) must leave /api/data-status open,
    while still protecting a normal endpoint. Guards against the router being
    public but the middleware blocking it."""
    from app.main import app  # imports the app with auth_guard middleware attached

    # No `with` block → lifespan/data-load is skipped (fast); middleware still runs.
    client = TestClient(app)

    public = client.get("/api/data-status")
    assert public.status_code == 200

    protected = client.get("/api/ports")
    assert protected.status_code == 401


def test_data_status_missing_files_are_null_not_error(monkeypatch, tmp_path):
    """When a channel has no file on disk, last_modified/source are null, no crash."""
    monkeypatch.setattr(router_module, "EXCEL_PATH", tmp_path / "nope.xlsx")
    monkeypatch.setattr(router_module, "ACTUALS_PATH", tmp_path / "nope-actuals.xlsx")
    monkeypatch.setattr(router_module, "ALIGNED_PATH", tmp_path / "nope-aligned.xlsx")
    monkeypatch.setattr(router_module, "EVENTS_PATH", tmp_path / "nope-events.xlsx")

    body = _client().get("/api/data-status").json()
    pred = body["channels"]["predictions"]
    assert pred["last_modified"] is None
    assert pred["source"] is None
