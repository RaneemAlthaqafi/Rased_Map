from __future__ import annotations

import json
import sys
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from app.api.router import router  # noqa: E402
from app.models.schemas import PortMeta  # noqa: E402
from app.services import auth_store  # noqa: E402


def test_auth_seed_file_supports_username_email_port_scope_and_24h_tokens(monkeypatch, tmp_path):
    seed_path = tmp_path / "auth_users.json"
    seed_path.write_text(
        json.dumps(
            [
                {
                    "id": "PORT-35",
                    "username": "AlRuqai",
                    "password": "secret-port",
                    "name": "Al-Ruqai",
                    "role": "port",
                    "port_cd": 35,
                    "country": "Kuwait",
                },
                {
                    "username": "operator35",
                    "email": "operator35@example.test",
                    "employee_id": "5550001",
                    "name": "Operator 35",
                    "role": "operator",
                    "port_cd": 35,
                },
            ]
        ),
        encoding="utf-8",
    )
    monkeypatch.setattr(auth_store, "AUTH_DB_PATH", tmp_path / "auth.sqlite3")
    monkeypatch.setattr(auth_store, "AUTH_USERS_FILE", seed_path)
    monkeypatch.setattr(auth_store, "AUTH_USERS_JSON", "")
    monkeypatch.setattr(auth_store, "AUTH_HOURS", 24)

    auth_store.init_auth_store()

    token, port_user = auth_store.authenticate("AlRuqai", "secret-port")
    assert port_user.port_cd == 35
    assert port_user.to_api()["allowed_port_cds"] == [35]
    assert port_user.to_api()["scope"] == "port"

    verified = auth_store.verify_token(token)
    assert verified.username == "AlRuqai"
    assert verified.port_cd == 35

    _, operator = auth_store.authenticate("operator35@example.test", "5550001")
    assert operator.username == "operator35"
    assert operator.port_cd == 35


def test_custom_admin_seed_can_restart_without_username_conflict(monkeypatch, tmp_path):
    seed_path = tmp_path / "auth_users.json"
    seed_path.write_text(
        json.dumps(
            {
                "users": [
                    {
                        "email": "Admin@example.test",
                        "password": "A123",
                        "name": "Custom Admin",
                        "role": "admin",
                    }
                ]
            }
        ),
        encoding="utf-8",
    )
    monkeypatch.setattr(auth_store, "AUTH_DB_PATH", tmp_path / "auth.sqlite3")
    monkeypatch.setattr(auth_store, "AUTH_USERS_FILE", seed_path)
    monkeypatch.setattr(auth_store, "AUTH_USERS_JSON", "")
    monkeypatch.setattr(auth_store, "ADMIN_EMAIL", "admin@rasid.local")
    monkeypatch.setattr(auth_store, "ADMIN_PASSWORD", "Default123")
    monkeypatch.setattr(auth_store, "ADMIN_NAME", "Default Admin")

    auth_store.init_auth_store()
    auth_store.init_auth_store()

    _, user = auth_store.authenticate("Admin@example.test", "A123")
    assert user.role == "admin"
    assert user.to_api()["scope"] == "all"


def test_port_scoped_user_gets_only_allowed_ports_and_403_for_other_port(monkeypatch):
    scoped = auth_store.AuthUser(
        id="PORT-35",
        email="alruqai@ports.rased.local",
        username="AlRuqai",
        name="Al-Ruqai",
        role="port",
        port_cd=35,
    )
    app = FastAPI()

    @app.middleware("http")
    async def inject_user(request: Request, call_next):
        request.state.current_user = scoped
        return await call_next(request)

    app.include_router(router)
    client = TestClient(app)

    monkeypatch.setattr(
        "app.api.router.data_store.get_ports",
        lambda: [
            PortMeta(
                port_cd=31,
                port_name="Al-Batha",
                latitude=24.1,
                longitude=51.5,
                arrival="in",
                departure="out",
                segment="cargo",
            ),
            PortMeta(
                port_cd=35,
                port_name="Al-Ruqai",
                latitude=29.0,
                longitude=46.6,
                arrival="in",
                departure="out",
                segment="passengers",
            ),
        ],
    )
    monkeypatch.setattr("app.api.router.data_store.get_hourly_forecast", lambda **_: [])

    ports = client.get("/api/ports")
    assert ports.status_code == 200
    assert [item["port_cd"] for item in ports.json()] == [35]

    allowed = client.get("/api/forecast/hourly?port_cd=35&group=1&date=2026-06-24")
    assert allowed.status_code == 200

    denied = client.get("/api/forecast/hourly?port_cd=31&group=1&date=2026-06-24")
    assert denied.status_code == 403
