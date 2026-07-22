from __future__ import annotations

import sys
import json
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from app.services import activity_store, auth_store  # noqa: E402
from app.services.auth_store import AuthUser  # noqa: E402


def _user(email: str, port_cd: int | None = 35, role: str = "operator") -> AuthUser:
    return AuthUser(
        id=email,
        email=email,
        username=email.split("@", 1)[0],
        name=email.split("@", 1)[0],
        role=role,
        port_cd=port_cd,
        country="الكويت" if port_cd else "",
    )


def test_activity_store_records_and_summarizes(monkeypatch, tmp_path):
    monkeypatch.setattr(activity_store, "ACTIVITY_DB_PATH", tmp_path / "activity.sqlite3")
    monkeypatch.setattr(auth_store, "AUTH_DB_PATH", tmp_path / "auth.sqlite3")
    monkeypatch.setattr(auth_store, "AUTH_USERS_FILE", tmp_path / "auth_users.json")
    monkeypatch.setattr(auth_store, "AUTH_USERS_JSON", "")
    activity_store.init_activity_store()

    now = datetime.now(timezone.utc)
    activity_store.record_event(
        user=_user("operator@zatca.gov.sa"),
        event_type="login",
        page_path="/login",
        module="auth",
        occurred_at=now - timedelta(minutes=3),
    )
    activity_store.record_event(
        user=_user("operator@zatca.gov.sa"),
        event_type="dashboard_opened",
        page_path="/rased",
        module="dashboard",
        occurred_at=now - timedelta(minutes=2),
    )
    activity_store.record_event(
        user=_user("admin@zatca.gov.sa", port_cd=None, role="admin"),
        event_type="monitoring_opened",
        page_path="/monitoring",
        module="monitoring",
        occurred_at=now - timedelta(minutes=1),
    )

    snapshot = activity_store.monitoring_snapshot()

    assert snapshot["kpis"]["users_online"] == 2
    assert snapshot["kpis"]["active_sessions"] == 2
    assert snapshot["kpis"]["ports_currently_active"] == 1
    assert any(user["email"] == "operator@zatca.gov.sa" for user in snapshot["users"])
    assert any(port["port_cd"] == 35 for port in snapshot["ports"])
    assert snapshot["recent_events"][0]["event_type"] == "monitoring_opened"

    listed = activity_store.list_events(filters={"port_cd": 35})
    assert {item["event_type"] for item in listed["items"]} == {"login", "dashboard_opened"}


def test_activity_store_cursor_paginates(monkeypatch, tmp_path):
    monkeypatch.setattr(activity_store, "ACTIVITY_DB_PATH", tmp_path / "activity.sqlite3")
    monkeypatch.setattr(auth_store, "AUTH_DB_PATH", tmp_path / "auth.sqlite3")
    monkeypatch.setattr(auth_store, "AUTH_USERS_FILE", tmp_path / "auth_users.json")
    monkeypatch.setattr(auth_store, "AUTH_USERS_JSON", "")
    activity_store.init_activity_store()

    user = _user("operator@zatca.gov.sa")
    base = datetime.now(timezone.utc) - timedelta(hours=1)
    for i in range(3):
        activity_store.record_event(
            user=user,
            event_type="filter_changed",
            page_path="/rased",
            module="dashboard",
            occurred_at=base + timedelta(minutes=i),
        )

    first = activity_store.list_events(limit=2)
    second = activity_store.list_events(limit=2, cursor=first["next_cursor"])

    assert len(first["items"]) == 2
    assert first["next_cursor"] is not None
    assert len(second["items"]) == 1


def test_monitoring_snapshot_includes_configured_accounts_without_events(monkeypatch, tmp_path):
    seed_path = tmp_path / "auth_users.json"
    seed_path.write_text(
        json.dumps(
            {
                "users": [
                    {
                        "id": "PORT-35-A",
                        "email": "operator35@example.test",
                        "password": "Op35",
                        "name": "Operator 35",
                        "role": "operator",
                        "port_cd": 35,
                    },
                    {
                        "id": "PORT-42-A",
                        "email": "operator42@example.test",
                        "password": "Op42",
                        "name": "╪╕┬ج╪ةظ¤£bad",
                        "role": "operator",
                        "port_cd": 42,
                    },
                    {
                        "id": "PORT-GENERIC-35",
                        "username": "AlRuqai",
                        "password": "Port35",
                        "name": "Al-Ruqai",
                        "role": "port",
                        "port_cd": 35,
                    },
                ]
            }
        ),
        encoding="utf-8",
    )
    monkeypatch.setattr(activity_store, "ACTIVITY_DB_PATH", tmp_path / "activity.sqlite3")
    monkeypatch.setattr(auth_store, "AUTH_DB_PATH", tmp_path / "auth.sqlite3")
    monkeypatch.setattr(auth_store, "AUTH_USERS_FILE", seed_path)
    monkeypatch.setattr(auth_store, "AUTH_USERS_JSON", "")
    monkeypatch.setattr(auth_store, "ADMIN_EMAIL", "admin@example.test")
    monkeypatch.setattr(auth_store, "ADMIN_PASSWORD", "Admin123")

    auth_store.init_auth_store()
    activity_store.init_activity_store()

    snapshot = activity_store.monitoring_snapshot()

    emails = {user["email"] for user in snapshot["users"]}
    assert "operator35@example.test" in emails
    assert "operator42@example.test" in emails
    assert "admin@example.test" in emails
    assert "alruqai@ports.rased.local" not in emails
    assert {port["port_cd"] for port in snapshot["ports"]} >= {35, 42}
    operator35 = next(user for user in snapshot["users"] if user["email"] == "operator35@example.test")
    assert operator35["events_today"] == 0
    assert operator35["status"] == "inactive"
    operator42 = next(user for user in snapshot["users"] if user["email"] == "operator42@example.test")
    assert "╪" not in operator42["name"]
