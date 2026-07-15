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


def test_manual_employee_rows_update_resource_table(monkeypatch, tmp_path):
    monkeypatch.setenv("RASED_QMO_MANUAL_RESOURCES_FILE", str(tmp_path / "manual-resources.json"))
    date = "2026-04-08"

    before = qmo_store.get_resource_table(qmo_store.KHAFJI_PORT_CD, date)
    target_row = None
    target_cell = None
    for row in before["rows"]:
        for cell in row["shifts"]:
            if cell.get("recommendedEmployees") is not None:
                target_row = row
                target_cell = cell
                break
        if target_row and target_cell:
            break

    assert target_row is not None
    assert target_cell is not None

    saved = qmo_store.save_manual_resource_override(
        port_cd=qmo_store.KHAFJI_PORT_CD,
        date=date,
        shift_id=target_cell["shiftId"],
        rows=[
            {
                "rowId": target_row["rowId"],
                "shiftId": target_cell["shiftId"],
                "recommendedEmployees": 0,
                "recommendedLanes": target_cell.get("recommendedLanes"),
            }
        ],
        notes="manual employee row QA",
    )

    assert saved["success"] is True
    assert saved["override"]["rows"][0]["recommendedEmployees"] == 0

    after = qmo_store.get_resource_table(qmo_store.KHAFJI_PORT_CD, date)
    updated_row = next(row for row in after["rows"] if row["rowId"] == target_row["rowId"])
    updated_cell = next(cell for cell in updated_row["shifts"] if cell["shiftId"] == target_cell["shiftId"])

    assert updated_cell["recommendedEmployees"] == 0
    assert updated_cell["extraEmployees"] == 0
