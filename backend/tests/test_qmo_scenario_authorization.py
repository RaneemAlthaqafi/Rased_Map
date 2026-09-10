from types import SimpleNamespace
import sys
from pathlib import Path

import pytest
from fastapi import HTTPException

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from app.api import router as api


def _request(*, user_id="USER-35", role="operator", port_cd=35):
    user = SimpleNamespace(id=user_id, role=role, port_cd=port_cd)
    return SimpleNamespace(state=SimpleNamespace(current_user=user))


def test_scoped_user_lists_only_owned_scenarios(monkeypatch):
    captured = {}

    def fake_list(owner_user_id=None):
        captured["owner"] = owner_user_id
        return []

    monkeypatch.setattr(api.qmo_service, "list_scenarios", fake_list)

    assert api.qmo_scenarios(_request()) == []
    assert captured == {"owner": "USER-35"}


def test_admin_lists_all_scenarios(monkeypatch):
    captured = {}

    def fake_list(owner_user_id=None):
        captured["owner"] = owner_user_id
        return []

    monkeypatch.setattr(api.qmo_service, "list_scenarios", fake_list)

    assert api.qmo_scenarios(_request(user_id="ADMIN", role="admin", port_cd=None)) == []
    assert captured == {"owner": None}


def test_query_parameters_cannot_bypass_scenario_scope(monkeypatch):
    monkeypatch.setattr(
        api.qmo_service,
        "scenario_metadata",
        lambda _scenario_id: {
            "id": 9,
            "is_baseline": False,
            "owner_user_id": "OTHER-USER",
            "port_cd": 35,
        },
    )

    with pytest.raises(HTTPException) as exc:
        api._assert_qmo_scenario_access(_request(), 9)

    assert exc.value.status_code == 403


def test_scoped_user_cannot_access_admin_sync(monkeypatch):
    monkeypatch.setattr(
        api.qmo_service,
        "sync_rased_volume_predictions",
        lambda: {"volume_rows": 1},
    )

    with pytest.raises(HTTPException) as exc:
        api.qmo_sync_rased_volume(_request())

    assert exc.value.status_code == 403


def test_qmo_admin_operations_require_an_authenticated_user():
    request_without_auth_middleware = SimpleNamespace(state=SimpleNamespace())

    with pytest.raises(HTTPException) as exc:
        api.qmo_sync_rased_volume(request_without_auth_middleware)

    assert exc.value.status_code == 401


def test_admin_baseline_access_rejects_non_baseline(monkeypatch):
    monkeypatch.setattr(
        api.qmo_service,
        "scenario_metadata",
        lambda _scenario_id: {
            "id": 3,
            "is_baseline": False,
            "owner_user_id": "USER-35",
            "port_cd": 35,
        },
    )

    with pytest.raises(HTTPException) as exc:
        api._assert_qmo_scenario_access(
            _request(user_id="ADMIN", role="admin", port_cd=None),
            3,
            baseline_only=True,
        )

    assert exc.value.status_code == 403


def test_manager_calculation_is_scoped_to_port_and_selected_date(monkeypatch):
    captured = {}
    monkeypatch.setattr(
        api.qmo_service,
        "scenario_metadata",
        lambda _scenario_id: {
            "id": 7,
            "is_baseline": False,
            "owner_user_id": "USER-35",
            "port_cd": 35,
        },
    )

    def fake_calculate(scenario_id, port_name=None, date=None):
        captured.update(scenario_id=scenario_id, port_name=port_name, date=date)
        return {"scenario_id": scenario_id}

    monkeypatch.setattr(api.qmo_service, "calculate", fake_calculate)

    api.qmo_calculate(
        _request(),
        scenario_id=7,
        port_cd=None,
        port_name="Al Raqee",
        date="2026-03-18",
    )

    assert captured == {
        "scenario_id": 7,
        "port_name": "Al Raqee",
        "date": "2026-03-18",
    }


def test_manager_cannot_request_forecast_dates_for_another_port(monkeypatch):
    monkeypatch.setattr(
        api.qmo_service,
        "scenario_metadata",
        lambda _scenario_id: {
            "id": 7,
            "is_baseline": False,
            "owner_user_id": "USER-35",
            "port_cd": 35,
        },
    )

    with pytest.raises(HTTPException) as exc:
        api.qmo_forecast_dates(_request(), 7, "Al Khafji")

    assert exc.value.status_code == 403


def test_resource_upload_rejects_scoped_users_before_reading_files():
    with pytest.raises(HTTPException) as exc:
        api.upload_qmo_resources(_request(), real_port=None, real_employee=None)
    assert exc.value.status_code == 403


def test_resource_upload_requires_authenticated_admin():
    with pytest.raises(HTTPException) as exc:
        api.upload_qmo_resources(SimpleNamespace(state=SimpleNamespace()), real_port=None, real_employee=None)
    assert exc.value.status_code == 401
