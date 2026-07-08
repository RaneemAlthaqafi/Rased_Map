from __future__ import annotations

import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from app.services import qmo_store  # noqa: E402


def test_manual_resource_override_is_scoped_to_khafji(monkeypatch, tmp_path):
    monkeypatch.setenv("RASED_QMO_MANUAL_RESOURCES_FILE", str(tmp_path / "manual-resources.json"))

    saved = qmo_store.save_manual_resource_override(
        port_cd=qmo_store.KHAFJI_PORT_CD,
        date="2026-07-08",
        shift_id="Shift 2",
        resources={"passports": 12, "vehicles": 6, "inspection": 4, "cargo": 2},
        notes="manual staging QA",
    )

    assert saved["success"] is True
    assert saved["override"]["shift_id"] == "2"
    assert saved["override"]["resources"]["passports"] == 12

    listed = qmo_store.get_manual_resource_overrides(port_cd=qmo_store.KHAFJI_PORT_CD, date="2026-07-08")
    assert listed["overrides"] == [saved["override"]]

    with pytest.raises(ValueError):
        qmo_store.save_manual_resource_override(
            port_cd=35,
            date="2026-07-08",
            shift_id="1",
            resources={"passports": 1, "vehicles": 1, "inspection": 1, "cargo": 1},
        )
