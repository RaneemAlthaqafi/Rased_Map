"""HTTP + generation-logic tests for the auto-generated QMO shift roster."""
from types import SimpleNamespace
from datetime import date

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.api.router import router
from app.services.qmo import roster as roster_engine
from app.services.qmo import service
from app.services.qmo.models import (
    Employee, PortConfig, Scenario, create_all_tables, get_engine, get_session_factory,
)


@pytest.fixture
def flow(tmp_path, monkeypatch):
    import pandas as pd
    from app.services import data_store

    engine = get_engine(str(tmp_path / "roster.db"))
    create_all_tables(engine)
    factory = get_session_factory(engine)
    monkeypatch.setattr(service, "get_session", factory)
    monkeypatch.setattr(data_store, "_df", pd.DataFrame([
        {"PORT_CD": 35, "GROUP": group, "DATE_STR": f"2026-{month}-{day:02d}",
         "HOUR": hour, "PREDICT_HOUR": 10}
        for month, count in (("08", 31), ("09", 30))
        for day in range(1, count + 1) for hour in range(24) for group in (1, 2, 3, 4)
    ]))

    app = FastAPI()

    @app.middleware("http")
    async def identity(request, call_next):
        role = request.headers.get("x-test-role")
        if role:
            request.state.current_user = SimpleNamespace(
                id="admin" if role == "admin" else "owner",
                role=role,
                port_cd=None if role == "admin" else 35,
            )
        return await call_next(request)

    app.include_router(router)
    with TestClient(app) as client:
        yield SimpleNamespace(client=client, factory=factory)
    engine.dispose()


ADMIN = {"x-test-role": "admin"}


def seed_employee(flow, port_name, lane_type, job_family, shift_1=0, shift_2=0, shift_3=0):
    """Seed a baseline Employee row -- the roster reads structural headcount
    fresh from here now (see service._employee_shift_counts), never from
    QMORosterRule itself (which no longer stores shift counts at all)."""
    with flow.factory() as session:
        baseline = session.query(Scenario).filter(Scenario.is_baseline == True).first()
        if baseline is None:
            baseline = Scenario(is_baseline=True)
            session.add(baseline)
            session.commit()
        session.add(Employee(
            scenario_id=baseline.id, port_name=port_name, lane_type=lane_type,
            employee_role=job_family, shift_1=shift_1, shift_2=shift_2, shift_3=shift_3,
            total_employees=shift_1 + shift_2 + shift_3, productivity_per_hour=30,
        ))
        session.commit()
        return baseline.id


def test_create_and_list_roster_rule(flow):
    seed_employee(flow, "Al Raqee", "Cargo", "Customs Inspection", 10, 7, 6)
    resp = flow.client.post(
        "/api/qmo/roster-rules",
        headers=ADMIN,
        json={
            "port_name": "Al Raqee",
            "lane_type": "Cargo",
            "job_family": "Customs Inspection",
            "surplus_count": 7,
        },
    )
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["shift1Min"] == 10
    assert body["peakShift"] == 1
    assert body["peakShiftSource"] == "volume"

    listing = flow.client.get("/api/qmo/roster-rules", headers=ADMIN)
    assert listing.status_code == 200
    assert len(listing.json()) == 1


def test_create_roster_only_employee_does_not_add_qmo_capacity(flow):
    response = flow.client.post(
        "/api/qmo/roster-rules",
        headers=ADMIN,
        json={
            "port_name": "Al Raqee", "lane_type": "Passenger",
            "job_family": "Administrative Support",
            "shift_1": 2, "shift_2": 1, "shift_3": 0,
            "total_employees": 4, "productivity_per_hour": 1, "roster_only": True,
        },
    )
    assert response.status_code == 200, response.text
    assert response.json()["jobFamily"] == "Administrative Support"
    assert response.json()["totalEmployees"] == 4

    with flow.factory() as session:
        employee = session.query(Employee).filter_by(
            port_name="Al Raqee", employee_role="Administrative Support",
        ).one()
        assert employee.shift_1 == 2
        assert session.query(PortConfig).filter_by(
            port_name="Al Raqee", employee_role="Administrative Support",
        ).count() == 0

    listing = flow.client.get(
        "/api/qmo/roster-rules", headers=ADMIN, params={"port_name": "Al Raqee"},
    )
    assert listing.status_code == 200
    assert [row["jobFamily"] for row in listing.json()] == ["Administrative Support"]


def test_create_roster_only_employee_validates_staffing_and_auth(flow):
    payload = {
        "port_name": "Al Raqee", "lane_type": "Passenger", "job_family": "Support",
        "shift_1": 2, "shift_2": 2, "shift_3": 1,
        "total_employees": 4, "productivity_per_hour": 1, "roster_only": True,
    }
    denied = flow.client.post(
        "/api/qmo/roster-rules", headers={"x-test-role": "operator"}, json=payload,
    )
    assert denied.status_code == 403
    invalid = flow.client.post("/api/qmo/roster-rules", headers=ADMIN, json=payload)
    assert invalid.status_code == 400
    assert "sum of all shifts" in invalid.json()["detail"]


def test_non_admin_cannot_write_roster_rules(flow):
    resp = flow.client.post(
        "/api/qmo/roster-rules",
        headers={"x-test-role": "operator"},
        json={"port_name": "Al Raqee", "lane_type": "Cargo", "job_family": "X"},
    )
    assert resp.status_code == 403


def test_non_admin_read_is_scoped_to_their_own_port(flow):
    flow.client.post(
        "/api/qmo/roster-rules", headers=ADMIN,
        json={"port_name": "Al Raqee", "lane_type": "Cargo", "job_family": "Customs Inspection"},
    )
    # operator's fixture port_cd is 35 == "Al Raqee" (see config.json port_codes)
    resp = flow.client.get("/api/qmo/roster-rules", headers={"x-test-role": "operator"})
    assert resp.status_code == 200
    assert all(r["portName"] == "Al Raqee" for r in resp.json())


def test_duplicate_rule_rejected(flow):
    payload = {"port_name": "Al Raqee", "lane_type": "Cargo", "job_family": "Customs Inspection"}
    first = flow.client.post("/api/qmo/roster-rules", headers=ADMIN, json=payload)
    assert first.status_code == 200
    second = flow.client.post("/api/qmo/roster-rules", headers=ADMIN, json=payload)
    assert second.status_code == 400


def test_peak_shift_uses_live_data_store(flow, monkeypatch):
    # peak_shift is derived from data_store, the canonical volume table
    # shared with Map -- populated the moment someone uploads the main
    # prediction file, no separate QMO sync/snapshot involved.
    # Al Raqee = port_cd 35; Cargo = group_ids 3 (Arrival) / 4 (Departure)
    # per config.json's group_mappings. Hours 0-2 are a deliberate spike so
    # Shift 3 (23-7) should win via the shared peak_hours definition.
    import pandas as pd
    from app.services import data_store

    live_rows = []
    for hour in range(24):
        value = 500.0 if hour in (0, 1, 2) else 50.0
        live_rows.append(dict(PORT_CD=35, GROUP=3, DATE_STR="2026-08-01", HOUR=hour, PREDICT_HOUR=value))
    monkeypatch.setattr(data_store, "_df", pd.DataFrame(live_rows))

    resp = flow.client.post(
        "/api/qmo/roster-rules",
        headers=ADMIN,
        json={"port_name": "Al Raqee", "lane_type": "Cargo", "job_family": "Customs Inspection",
              "shift_1_min": 1, "shift_2_min": 1, "shift_3_min": 1},
    )
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["peakShift"] == 3
    assert body["peakShiftSource"] == "volume"


def test_peak_shift_is_not_client_settable(flow, monkeypatch):
    # No volume data at all -> falls back to argmax(shift mins, read fresh
    # from Employee). shift_3 is the largest, so peak_shift must land on 3
    # regardless of the (bogus) client-supplied value of 1.
    import pandas as pd
    from app.services import data_store
    monkeypatch.setattr(data_store, "_df", pd.DataFrame())
    seed_employee(flow, "Al Raqee", "Cargo", "Customs Inspection", 1, 1, 9)
    resp = flow.client.post(
        "/api/qmo/roster-rules",
        headers=ADMIN,
        json={"port_name": "Al Raqee", "lane_type": "Cargo", "job_family": "Customs Inspection",
              "peak_shift": 1},
    )
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["peakShift"] == 3
    assert body["peakShiftSource"] == "default"

    rule_id = body["id"]
    update = flow.client.patch(
        f"/api/qmo/roster-rules/{rule_id}",
        headers=ADMIN, json={"peak_shift": 2},
    )
    assert update.status_code == 200
    # Still re-derived (still 3, since shift_3_min is still largest and no
    # volume data exists), not the client-supplied 2.
    assert update.json()["peakShift"] == 3
    assert update.json()["peakShiftSource"] == "default"


def test_surplus_suggestion_needs_review_without_productivity_config(flow):
    resp = flow.client.post(
        "/api/qmo/roster-rules",
        headers=ADMIN,
        json={"port_name": "Al Raqee", "lane_type": "Cargo", "job_family": "Customs Inspection",
              "shift_1_min": 10, "shift_2_min": 5, "shift_3_min": 3, "surplus_count": 1},
    )
    rule_id = resp.json()["id"]

    suggestion = flow.client.get(f"/api/qmo/roster-rules/{rule_id}/surplus-suggestion", headers=ADMIN)
    assert suggestion.status_code == 200, suggestion.text
    body = suggestion.json()
    assert body["needsHumanReview"] is True
    assert body["reviewReasons"] == ["no_productivity_config"]
    assert body["suggestedSurplus"] == 1  # unchanged from current_surplus


def test_surplus_suggestion_from_live_volume_and_productivity_config(flow, monkeypatch):
    import pandas as pd
    from app.services import data_store

    # Shift 1 window is 7-15. Baseline 100/hr, sustained spike 250-260/hr at 11-13.
    live_rows = []
    for hour in range(7, 15):
        value = 260.0 if hour in (11, 12, 13) else 100.0
        live_rows.append(dict(PORT_CD=35, GROUP=3, DATE_STR="2026-08-01", HOUR=hour, PREDICT_HOUR=value))
    monkeypatch.setattr(data_store, "_df", pd.DataFrame(live_rows))

    seed_employee(flow, "Al Raqee", "Cargo", "Customs Inspection", 10, 5, 3)
    resp = flow.client.post(
        "/api/qmo/roster-rules",
        headers=ADMIN,
        json={"port_name": "Al Raqee", "lane_type": "Cargo", "job_family": "Customs Inspection",
              "surplus_count": 1, "productivity_per_hour": 20.0},
    )
    body = resp.json()
    assert body["peakShift"] == 1
    assert body["productivityPerHour"] == 20.0
    rule_id = body["id"]

    suggestion = flow.client.get(f"/api/qmo/roster-rules/{rule_id}/surplus-suggestion", headers=ADMIN)
    assert suggestion.status_code == 200, suggestion.text
    result = suggestion.json()
    # ceil(260 / 20) = 13 needed at peak, vs. 10 configured -> suggested surplus 3
    assert result["suggestedSurplus"] == 3
    assert result["needsHumanReview"] is False
    assert result["peakHourVolume"] == 260.0


def test_roster_port_settings_default_and_update(flow):
    default = flow.client.get(
        "/api/qmo/roster-port-settings",
        headers=ADMIN, params={"port_name": "Al Raqee"},
    )
    assert default.status_code == 200
    assert default.json() == {"portName": "Al Raqee", "workDays": 12, "restDays": 6, "rotationPattern": "fixed", "cycleStartDate": "2026-01-01"}

    updated = flow.client.patch(
        "/api/qmo/roster-port-settings",
        headers=ADMIN, params={"port_name": "Al Raqee"}, json={"work_days": 4, "rest_days": 2},
    )
    assert updated.status_code == 200
    assert updated.json()["workDays"] == 4
    assert updated.json()["restDays"] == 2


def test_generate_and_fetch_roster_grid(flow):
    seed_employee(flow, "Al Raqee", "Cargo", "Customs Inspection", 3, 2, 2)
    flow.client.post(
        "/api/qmo/roster-rules",
        headers=ADMIN,
        json={"port_name": "Al Raqee", "lane_type": "Cargo", "job_family": "Customs Inspection"},
    )

    gen = flow.client.post(
        "/api/qmo/roster/generate",
        headers=ADMIN, params={"port_name": "Al Raqee", "month": "2026-08"},
    )
    assert gen.status_code == 200, gen.text
    gen_body = gen.json()
    assert gen_body["rulesProcessed"] == 1
    assert gen_body["assignmentsCreated"] == 7 * 31  # 3+2+2 employees x 31 days in August

    grid = flow.client.get(
        "/api/qmo/roster",
        headers=ADMIN, params={"port_name": "Al Raqee", "month": "2026-08"},
    )
    assert grid.status_code == 200, grid.text
    grid_body = grid.json()
    assert len(grid_body["days"]) == 31
    assert len(grid_body["rows"]) == 7
    for row in grid_body["rows"]:
        assert set(row["cells"].keys()) == set(grid_body["days"])
        assert all(v in {"D", "S", "N", "REST"} for v in row["cells"].values())


def test_update_roster_rule_clears_stale_assignments(flow):
    seed_employee(flow, "Al Raqee", "Cargo", "Customs Inspection", 2, 0, 0)
    create = flow.client.post(
        "/api/qmo/roster-rules",
        headers=ADMIN,
        json={"port_name": "Al Raqee", "lane_type": "Cargo", "job_family": "Customs Inspection"},
    )
    rule_id = create.json()["id"]
    flow.client.post(
        "/api/qmo/roster/generate",
        headers=ADMIN, params={"port_name": "Al Raqee", "month": "2026-08"},
    )
    before = flow.client.get(
        "/api/qmo/roster",
        headers=ADMIN, params={"port_name": "Al Raqee", "month": "2026-08"},
    ).json()
    assert len(before["rows"]) == 2

    # Any successful save clears stale assignments, regardless of which
    # (still-editable) field changed -- shift counts aren't settable here
    # anymore, so this exercises surplus_count instead.
    update = flow.client.patch(
        f"/api/qmo/roster-rules/{rule_id}",
        headers=ADMIN, json={"surplus_count": 1},
    )
    assert update.status_code == 200
    assert update.json()["cleared_assignments"] == 2 * 31

    after = flow.client.get(
        "/api/qmo/roster",
        headers=ADMIN, params={"port_name": "Al Raqee", "month": "2026-08"},
    ).json()
    assert len(after["rows"]) == 0  # stale assignments cleared, not yet regenerated


def test_delete_roster_rule_cascades(flow):
    seed_employee(flow, "Al Raqee", "Cargo", "Customs Inspection", 1, 0, 0)
    create = flow.client.post(
        "/api/qmo/roster-rules",
        headers=ADMIN,
        json={"port_name": "Al Raqee", "lane_type": "Cargo", "job_family": "Customs Inspection"},
    )
    rule_id = create.json()["id"]
    flow.client.post(
        "/api/qmo/roster/generate",
        headers=ADMIN, params={"port_name": "Al Raqee", "month": "2026-08"},
    )
    delete = flow.client.delete(f"/api/qmo/roster-rules/{rule_id}", headers=ADMIN)
    assert delete.status_code == 200

    grid = flow.client.get(
        "/api/qmo/roster",
        headers=ADMIN, params={"port_name": "Al Raqee", "month": "2026-08"},
    ).json()
    assert len(grid["rows"]) == 0


# --- Pure generation-logic tests (no HTTP/DB needed) -----------------------

class _Rule:
    id = 1
    port_name = "Al Raqee"
    lane_type = "Cargo"
    job_family = "Customs Inspection"
    shift_1_min = 10
    shift_2_min = 7
    shift_3_min = 6
    surplus_count = 7
    peak_shift = 1


def test_build_pool_size_and_ids():
    pool = roster_engine.build_pool(_Rule())
    assert len(pool) == 30  # 10+7+6+7
    assert len(set(code for code, _ in pool)) == 30
    assert pool[0][0] == "Customs Inspection-Cargo Emp1"
    assert pool[0][1] == 1  # first shift_1 slot
    assert pool[-1][1] == 1  # surplus assigned to peak_shift=1


def test_generate_month_cycle_continues_across_months():
    result_aug = roster_engine.generate_month(_Rule(), "2026-08")
    result_sep = roster_engine.generate_month(_Rule(), "2026-09")
    emp = "Customs Inspection-Cargo Emp1"
    aug_by_date = {r.date: r.code for r in result_aug.rows if r.employee_code == emp}
    sep_by_date = {r.date: r.code for r in result_sep.rows if r.employee_code == emp}
    # Cycle is anchored to a fixed epoch, so Sep 1 continues Aug 31's rotation
    # rather than resetting -- verify by re-deriving both from the same
    # epoch-day formula and checking they agree with the generator's output.
    from datetime import date
    epoch = roster_engine.CYCLE_EPOCH
    offset = roster_engine.stagger_offsets(len(roster_engine.build_pool(_Rule())), 18)[0]
    for d, code in {**aug_by_date, **sep_by_date}.items():
        y, m, day = (int(p) for p in d.split("-"))
        epoch_idx = (date(y, m, day) - epoch).days
        expected_working = roster_engine.is_working_day(offset, epoch_idx, 12, 18)
        expected_code = "D" if expected_working else "REST"
        assert code == expected_code


def test_generate_month_custom_work_rest_pattern():
    from datetime import date

    result = roster_engine.generate_month(_Rule(), "2026-08", work_days=4, rest_days=2)
    emp = "Customs Inspection-Cargo Emp1"
    codes = [r.code for r in result.rows if r.employee_code == emp][:6]
    # First shift-1 employee has stagger offset 0, but the cycle is anchored
    # to the fixed epoch (not day 0 of the requested month), so expected
    # codes must be re-derived the same way, not hardcoded from day 0.
    cycle_len = 6  # 4 work + 2 rest
    expected = []
    for day_offset in range(6):
        d = date(2026, 8, 1 + day_offset)
        epoch_idx = (d - roster_engine.CYCLE_EPOCH).days
        working = roster_engine.is_working_day(0, epoch_idx, 4, cycle_len)
        expected.append("D" if working else "REST")
    assert codes == expected
    # and the pattern genuinely repeats every 4 work / 2 rest, not 12/6
    assert expected.count("REST") in (1, 2)  # within any 6-day window of a 4/2 cycle


def test_rest_day_ordinals_support_non_six_day_cycles():
    result = roster_engine.generate_month(
        _Rule(), "2026-01", work_days=4, rest_days=8, cycle_start_date="2026-01-01",
    )
    ordinals = {row.rest_day for row in result.rows if row.code == "REST"}
    assert ordinals == set(range(1, 9))
    assert all(row.rest_day is None for row in result.rows if row.code != "REST")


def test_rest_day_ordinals_continue_across_month_boundary():
    january = roster_engine.generate_month(
        _Rule(), "2026-01", work_days=4, rest_days=8, cycle_start_date="2026-01-01",
    )
    february = roster_engine.generate_month(
        _Rule(), "2026-02", work_days=4, rest_days=8, cycle_start_date="2026-01-01",
    )
    jan_last = {row.employee_code: row for row in january.rows if row.date == "2026-01-31"}
    feb_first = {row.employee_code: row for row in february.rows if row.date == "2026-02-01"}
    continuing = [code for code in jan_last if jan_last[code].code == feb_first[code].code == "REST"]
    assert continuing
    assert all(feb_first[code].rest_day == jan_last[code].rest_day + 1 for code in continuing)


def test_excel_calendar_uses_authoritative_rest_ordinals():
    from app.services.qmo.roster_export import _calendar_cell

    days = [f"2026-01-{day:02d}" for day in range(1, 9)]
    row = {
        "cells": {day: "REST" for day in days},
        "restDayOrdinals": {day: index for index, day in enumerate(days, 1)},
    }
    assert [_calendar_cell(row, days, index, {}) for index in range(8)] == [str(i) for i in range(1, 9)]

    recalled = {"cells": {days[0]: "D", days[1]: "REST"},
                "cellStatuses": {days[0]: "RECALLED", days[1]: "COMP_REST"}}
    hours = {"1": {"start": 7, "end": 15}}
    assert _calendar_cell(recalled, days, 0, hours) == "07:00*"
    assert _calendar_cell(recalled, days, 1, hours) == "CR"
    overtime = {"cells": {days[0]: "D"}, "cellStatuses": {days[0]: "OVERTIME:2"}}
    assert _calendar_cell(overtime, days, 0, hours) == "07:00 + OT2"


def test_recall_from_rest_is_compensated_without_exceeding_pool_or_work_limit():
    rule = SimpleNamespace(id=1, job_family="Inspector", lane_type="Passenger",
                           shift_1_min=2, shift_2_min=0, shift_3_min=0,
                           total_employees=6, surplus_count=0, peak_shift=1)
    required = {day.isoformat(): (4, 0, 0) for day in roster_engine.days_in_month("2026-01")}
    result = roster_engine.generate_month(
        rule, "2026-01", work_days=2, rest_days=2,
        cycle_start_date="2026-01-01", required_by_date=required,
    )
    assert len(result.rows) == 6 * 31
    recalled = [row for row in result.rows if row.status_code == "RECALLED"]
    compensated = [row for row in result.rows if row.status_code == "COMP_REST"]
    assert recalled
    assert len(recalled) == len(compensated)
    for employee in {row.employee_code for row in result.rows}:
        run = maximum = 0
        for row in sorted((row for row in result.rows if row.employee_code == employee), key=lambda row: row.date):
            run = run + 1 if row.code != "REST" else 0
            maximum = max(maximum, run)
        assert maximum <= 2


def test_overtime_precedes_rest_recall_and_preserves_base_team_pattern():
    rule = SimpleNamespace(id=1, job_family="Inspector", lane_type="Passenger",
                           shift_1_min=2, shift_2_min=2, shift_3_min=2,
                           total_employees=6, surplus_count=0, peak_shift=1)
    nominal = roster_engine.generate_month(
        rule, "2026-01", work_days=2, rest_days=2, cycle_start_date="2026-01-01",
    )
    required = {day.isoformat(): (2, 1, 1) for day in roster_engine.days_in_month("2026-01")}
    balanced = roster_engine.generate_month(
        rule, "2026-01", work_days=2, rest_days=2,
        cycle_start_date="2026-01-01", required_by_date=required,
    )
    nominal_cells = {(row.employee_code, row.date): row.code for row in nominal.rows}
    assert all(row.code == nominal_cells[row.employee_code, row.date]
               for row in balanced.rows if row.status_code and row.status_code.startswith("OVERTIME:"))
    first_day = [row for row in balanced.rows if row.date == "2026-01-01"]
    assert any(row.status_code == "OVERTIME:1" for row in first_day)
    assert not any(row.status_code == "RECALLED" for row in first_day)

    for employee in {row.employee_code for row in balanced.rows}:
        overtime = [date.fromisoformat(row.date) for row in balanced.rows
                    if row.employee_code == employee and row.status_code and row.status_code.startswith("OVERTIME:")]
        assert all((later - earlier).days >= 7 for earlier, later in zip(overtime, overtime[1:]))


def test_monthly_requirements_come_from_selected_rased_forecast(monkeypatch):
    import pandas as pd
    from app.services import data_store

    rows = [
        {"PORT_CD": 35, "GROUP": group, "DATE_STR": f"2026-02-{day:02d}",
         "HOUR": hour, "PREDICT_HOUR": 60 if hour == 8 else 20}
        for day in range(1, 29) for hour in range(24) for group in (1, 2)
    ]
    monkeypatch.setattr(data_store, "_df", pd.DataFrame(rows))
    requirements = service._monthly_required_staff("Al Raqee", "Passenger", "2026-02", 30)
    assert len(requirements) == 28
    assert requirements["2026-02-01"] == (4, 2, 2)

    partial = pd.DataFrame(rows)
    partial = partial[partial["DATE_STR"] <= "2026-02-10"]
    monkeypatch.setattr(data_store, "_df", partial)
    requirements = service._monthly_required_staff("Al Raqee", "Passenger", "2026-02", 30)
    assert sorted(requirements)[-1] == "2026-02-10"
    assert len(requirements) == 10

    monkeypatch.setattr(data_store, "_df", partial[partial["DATE_STR"] != "2026-02-05"])
    with pytest.raises(ValueError, match="missing day"):
        service._monthly_required_staff("Al Raqee", "Passenger", "2026-02", 30)
    with pytest.raises(ValueError, match="No Rased forecast"):
        service._monthly_required_staff("Al Raqee", "Passenger", "2026-03", 30)


def test_fixed_pattern_uses_whole_teams_instead_of_one_day_staircase():
    offsets = roster_engine.fixed_team_offsets(9, work_days=12, rest_days=6)
    assert offsets == [0, 0, 0, 6, 6, 6, 12, 12, 12]

    result = roster_engine.generate_month(_Rule(), "2026-08", work_days=12, rest_days=6)
    employee_rows = {}
    for row in result.rows:
        employee_rows.setdefault(row.employee_code, {})[row.date] = row.code == "REST"
    # Employees 1 and 2 are in the same fixed-shift team and therefore always
    # enter rest and return on exactly the same date.
    assert employee_rows["Customs Inspection-Cargo Emp1"] == employee_rows["Customs Inspection-Cargo Emp2"]
    # A different team is offset by a complete six-day block, not one day.
    assert employee_rows["Customs Inspection-Cargo Emp1"] != employee_rows["Customs Inspection-Cargo Emp7"]


def test_generate_month_flags_coverage_shortfall_when_pool_equals_minimum():
    class TightRule:
        id = 2
        port_name = "Al Raqee"
        lane_type = "Cargo"
        job_family = "Tight Family"
        shift_1_min = 12  # exactly the work-day count -> zero slack
        shift_2_min = 0
        shift_3_min = 0
        surplus_count = 0
        peak_shift = 1

    result = roster_engine.generate_month(TightRule(), "2026-08")
    assert len(result.warnings) > 0


_SHIFTS = [(7, 15, "Shift 1"), (15, 23, "Shift 2"), (23, 7, "Shift 3")]


def test_suggest_surplus_no_productivity_config_flags_review():
    result = roster_engine.suggest_surplus(
        hourly_totals={h: 100.0 for h in range(7, 15)}, shift_windows=_SHIFTS, peak_shift=1,
        shift_1_min=10, shift_2_min=5, shift_3_min=3, current_surplus=2,
        productivity_per_employee=None,
    )
    assert result.needs_human_review is True
    assert result.review_reasons == ["no_productivity_config"]
    assert result.suggested_surplus == 2  # unchanged


def test_suggest_surplus_no_volume_data_flags_review():
    result = roster_engine.suggest_surplus(
        hourly_totals={}, shift_windows=_SHIFTS, peak_shift=1,
        shift_1_min=10, shift_2_min=5, shift_3_min=3, current_surplus=2,
        productivity_per_employee=20.0,
    )
    assert result.needs_human_review is True
    assert result.review_reasons == ["no_volume_data"]


def test_suggest_surplus_computes_from_peak_volume_and_productivity():
    hourly = {h: 100.0 for h in range(7, 15)}
    hourly[11] = 250.0
    hourly[12] = 260.0
    hourly[13] = 240.0
    result = roster_engine.suggest_surplus(
        hourly_totals=hourly, shift_windows=_SHIFTS, peak_shift=1,
        shift_1_min=10, shift_2_min=5, shift_3_min=3, current_surplus=1,
        productivity_per_employee=20.0,
    )
    # ceil(260 / 20) = 13 needed at peak vs. 10 configured -> surplus 3
    assert result.suggested_surplus == 3
    assert result.needs_human_review is False
    assert result.peak_hour_volume == 260.0


def test_suggest_surplus_flags_large_jump_for_review():
    hourly = {h: 50.0 for h in range(7, 15)}
    hourly[11] = 1000.0
    hourly[12] = 1000.0
    hourly[13] = 1000.0
    result = roster_engine.suggest_surplus(
        hourly_totals=hourly, shift_windows=_SHIFTS, peak_shift=1,
        shift_1_min=2, shift_2_min=1, shift_3_min=1, current_surplus=0,
        productivity_per_employee=5.0,
    )
    assert result.suggested_surplus > 0
    assert result.needs_human_review is True
    assert "large_increase" in result.review_reasons


def test_suggest_surplus_no_peak_pattern_flags_review():
    result = roster_engine.suggest_surplus(
        hourly_totals={h: 100.0 for h in range(7, 15)}, shift_windows=_SHIFTS, peak_shift=1,
        shift_1_min=10, shift_2_min=5, shift_3_min=3, current_surplus=1,
        productivity_per_employee=20.0,
    )
    assert result.needs_human_review is True
    assert result.review_reasons == ["no_peak_pattern"]


def test_roster_xlsx_groups_and_colors_by_job_family():
    from app.services.qmo.roster_export import build_roster_xlsx

    grid = {
        "days": ["2026-08-01", "2026-08-02"],
        "shiftHours": {"1": {"start": 7, "end": 15}, "2": {"start": 15, "end": 23}, "3": {"start": 23, "end": 7}},
        "rows": [
            {"employeeCode": "A Emp1", "jobFamily": "Customs Inspection", "laneType": "Cargo",
             "assignedShift": 1, "cells": {"2026-08-01": "D", "2026-08-02": "REST"}},
            {"employeeCode": "A Emp2", "jobFamily": "Customs Inspection", "laneType": "Cargo",
             "assignedShift": 1, "cells": {"2026-08-01": "D", "2026-08-02": "D"}},
            {"employeeCode": "B Emp1", "jobFamily": "Cargo Handling", "laneType": "Cargo",
             "assignedShift": 2, "cells": {"2026-08-01": "S", "2026-08-02": "S"}},
        ],
        "warnings": [],
    }
    content = build_roster_xlsx(grid=grid, port_name="Al Raqee", month="2026-08", lang="en")
    assert len(content) > 0

    from io import BytesIO
    from openpyxl import load_workbook

    wb = load_workbook(BytesIO(content))
    ws = wb.active
    # header_row = 6 -> data starts at row 7; job-family text/color are col 2.
    # Rows are exported sorted by job_family, so don't assume input order.
    fill_by_family: dict[str, str] = {}
    for r in range(7, 10):
        family = ws.cell(row=r, column=2).value
        fill = ws.cell(row=r, column=2).fill.fgColor.rgb
        if family in fill_by_family:
            assert fill_by_family[family] == fill  # same family, same color
        fill_by_family[family] = fill
    assert len(set(fill_by_family.values())) == 2  # two distinct families, two colors


def test_roster_rule_job_family_must_match_a_configured_employee_role(flow):
    with flow.factory() as session:
        baseline = Scenario(is_baseline=True)
        session.add(baseline)
        session.commit()
        session.add(PortConfig(
            scenario_id=baseline.id, port_name="Al Raqee", lane_type="Cargo",
            direction="Arrival", type_track="Truck", stage="Inspection",
            stage_pct=1.0, num_lanes=2, process_time_sec=60.0, max_wait_min=5.0,
            lanes_per_employee=1.0, employee_role="Customs Inspection",
        ))
        session.commit()

    resp = flow.client.post(
        "/api/qmo/roster-rules",
        headers=ADMIN,
        json={"port_name": "Al Raqee", "lane_type": "Cargo", "job_family": "Not A Real Role",
              "shift_1_min": 1, "shift_2_min": 1, "shift_3_min": 1},
    )
    assert resp.status_code == 400
    assert "does not match" in resp.json()["detail"]

    ok = flow.client.post(
        "/api/qmo/roster-rules",
        headers=ADMIN,
        json={"port_name": "Al Raqee", "lane_type": "Cargo", "job_family": "Customs Inspection",
              "shift_1_min": 1, "shift_2_min": 1, "shift_3_min": 1},
    )
    assert ok.status_code == 200, ok.text


def test_roster_rule_without_any_port_config_is_not_blocked(flow):
    # No PortConfig rows exist for this port yet -- validation is skipped
    # rather than blocking roster setup before port config is uploaded.
    resp = flow.client.post(
        "/api/qmo/roster-rules",
        headers=ADMIN,
        json={"port_name": "Al Raqee", "lane_type": "Cargo", "job_family": "Anything",
              "shift_1_min": 1, "shift_2_min": 1, "shift_3_min": 1},
    )
    assert resp.status_code == 200, resp.text


def test_total_employees_is_employee_owned_not_rule_settable(flow):
    seed_employee(flow, "Al Raqee", "Cargo", "Customs Inspection", 5, 3, 2)
    resp = flow.client.post(
        "/api/qmo/roster-rules",
        headers=ADMIN,
        json={"port_name": "Al Raqee", "lane_type": "Cargo", "job_family": "Customs Inspection",
              "surplus_count": 1, "total_employees": 999},
    )
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["totalEmployees"] == 10  # Employee pool, never minimums plus legacy surplus

    # Simulates a fresh admin upload changing baseline headcount -- the
    # roster rule itself is never the source of this number, so total
    # recomputes from Employee automatically without any roster edit.
    with flow.factory() as session:
        emp = session.query(Employee).filter(
            Employee.port_name == "Al Raqee", Employee.lane_type == "Cargo",
            Employee.employee_role == "Customs Inspection",
        ).one()
        emp.shift_1 = 10
        session.commit()

    update = flow.client.patch(
        f"/api/qmo/roster-rules/{body['id']}",
        headers=ADMIN, json={"total_employees": 1},
    )
    assert update.status_code == 200
    assert update.json()["totalEmployees"] == 10  # Independent Employee pool remains unchanged


def test_roster_rule_writes_never_touch_baseline_employee(flow):
    # Confirmed business decision: baseline data is the stable default for
    # both QMO and the roster and must never change except through an
    # explicit admin file upload (resource_upload.replace_resources).
    # Creating/updating/deleting a roster rule through the roster UI/API
    # must NOT write to Employee -- only an explicit file upload does.
    with flow.factory() as session:
        baseline = Scenario(is_baseline=True)
        session.add(baseline)
        session.commit()
        session.add(Employee(
            scenario_id=baseline.id, port_name="Al Raqee", lane_type="Cargo",
            employee_role="Customs Inspection", shift_1=99, shift_2=99, shift_3=99,
        ))
        session.commit()
        baseline_id = baseline.id

    create = flow.client.post(
        "/api/qmo/roster-rules",
        headers=ADMIN,
        json={"port_name": "Al Raqee", "lane_type": "Cargo", "job_family": "Customs Inspection",
              "surplus_count": 0},
    )
    assert create.status_code == 200, create.text
    rule_id = create.json()["id"]

    # shift_1_min isn't even settable on a roster rule anymore -- confirm
    # a save with only a still-editable field leaves baseline untouched.
    update = flow.client.patch(
        f"/api/qmo/roster-rules/{rule_id}", headers=ADMIN, json={"surplus_count": 2},
    )
    assert update.status_code == 200, update.text

    delete = flow.client.delete(f"/api/qmo/roster-rules/{rule_id}", headers=ADMIN)
    assert delete.status_code == 200

    with flow.factory() as session:
        emp = session.query(Employee).filter(
            Employee.scenario_id == baseline_id, Employee.port_name == "Al Raqee",
            Employee.employee_role == "Customs Inspection",
        ).one()
        # Untouched by all three roster operations above.
        assert (emp.shift_1, emp.shift_2, emp.shift_3) == (99, 99, 99)


def test_rotating_teams_continue_across_months_and_change_only_after_rest():
    rule = SimpleNamespace(id=1, job_family='Inspector', lane_type='Cargo', shift_1_min=2, shift_2_min=2, shift_3_min=2, total_employees=9, surplus_count=0, peak_shift=1)
    rows = []
    for month in ('2026-01', '2026-02', '2026-03'):
        result = roster_engine.generate_month(rule, month, rotation_pattern='rotate_after_rest')
        assert not result.warnings
        rows.extend(result.rows)
    codes = {row.employee_code for row in rows}
    assert len(codes) == 9
    for code in codes:
        employee = sorted([r for r in rows if r.employee_code == code], key=lambda r: r.date)
        runs = []
        for row in employee:
            if runs and runs[-1][0] == row.code:
                runs[-1][1] += 1
            else:
                runs.append([row.code, 1])
        for label, length in runs[1:-1]:
            assert length == (6 if label == 'REST' else 12)
        shifts = [label for label, _ in runs if label != 'REST']
        assert all({'D': 'S', 'S': 'N', 'N': 'D'}[a] == b for a, b in zip(shifts, shifts[1:]))
    feb = roster_engine.generate_month(rule, '2026-02', rotation_pattern='rotate_after_rest')
    assert feb.rows == [r for r in rows if r.date.startswith('2026-02')]


def test_rotating_teams_are_balanced_across_the_complete_role_pool():
    rule = SimpleNamespace(id=1, job_family='Inspector', lane_type='Passenger', shift_1_min=3, shift_2_min=3, shift_3_min=3, total_employees=15, surplus_count=0, peak_shift=1)
    result = roster_engine.generate_month(rule, '2026-08', rotation_pattern='rotate_after_rest', cycle_start_date='2026-08-01')
    employees = {row.employee_code for row in result.rows}
    assert sum(code.endswith('[A]') for code in employees) == 5
    assert sum(code.endswith('[B]') for code in employees) == 5
    assert sum(code.endswith('[C]') for code in employees) == 5


def test_rotation_keeps_real_pool_and_reports_unequal_shift_shortages():
    rule = SimpleNamespace(id=1, job_family='Inspector', lane_type='Cargo', shift_1_min=6, shift_2_min=4, shift_3_min=2, total_employees=20, surplus_count=0, peak_shift=1)
    result = roster_engine.generate_month(rule, '2026-09', rotation_pattern='rotate_after_rest', cycle_start_date='2026-08-01')
    assert len(result.rows) == 20 * 30
    assert result.warnings
    assert all(w.gap == w.required - w.available > 0 for w in result.warnings)


def test_rotation_settings_validation_and_group_override(flow):
    endpoint = '/api/qmo/roster-port-settings'
    for patch in ({'rotation_pattern': 'unknown'}, {'cycle_start_date': '2026-02-30'}):
        assert flow.client.patch(endpoint, headers=ADMIN, params={'port_name': 'Al Raqee'}, json=patch).status_code == 400
    response = flow.client.patch(endpoint, headers=ADMIN, params={'port_name': 'Al Raqee'}, json={'rotation_pattern': 'rotate_after_rest', 'cycle_start_date': '2026-08-01'})
    assert response.status_code == 200
    assert response.json()['cycleStartDate'] == '2026-08-01'
    seed_employee(flow, 'Al Raqee', 'Cargo', 'Customs Inspection', 3, 2, 2)
    rule = service.create_roster_rule({'port_name': 'Al Raqee', 'lane_type': 'Cargo', 'job_family': 'Customs Inspection'})
    service.update_roster_rule(rule['id'], {'rotation_pattern': 'fixed'})
    service.generate_roster('Al Raqee', '2026-09')
    assert all(row['assignedShift'] != 0 for row in service.get_roster_grid('Al Raqee', '2026-09')['rows'])
    service.update_roster_rule(rule['id'], {'rotation_pattern': 'inherit'})
    assert service.get_roster_grid('Al Raqee', '2026-09')['rows'] == []
    service.generate_roster('Al Raqee', '2026-09')
    assert any(row['assignedShift'] == 0 for row in service.get_roster_grid('Al Raqee', '2026-09')['rows'])
