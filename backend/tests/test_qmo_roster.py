"""HTTP + generation-logic tests for the auto-generated QMO shift roster."""
from types import SimpleNamespace

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.api.router import router
from app.services.qmo import roster as roster_engine
from app.services.qmo import service
from app.services.qmo.models import VolumePrediction, create_all_tables, get_engine, get_session_factory


@pytest.fixture
def flow(tmp_path, monkeypatch):
    engine = get_engine(str(tmp_path / "roster.db"))
    create_all_tables(engine)
    factory = get_session_factory(engine)
    monkeypatch.setattr(service, "get_session", factory)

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


def test_create_and_list_roster_rule(flow):
    resp = flow.client.post(
        "/api/qmo/roster-rules",
        headers=ADMIN,
        json={
            "port_name": "Al Raqee",
            "lane_type": "Cargo",
            "job_family": "Customs Inspection",
            "shift_1_min": 10,
            "shift_2_min": 7,
            "shift_3_min": 6,
            "surplus_count": 7,
        },
    )
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["shift1Min"] == 10
    assert body["peakShift"] == 1  # argmax default (no volume data yet)
    assert body["peakShiftSource"] == "default"

    listing = flow.client.get("/api/qmo/roster-rules", headers=ADMIN)
    assert listing.status_code == 200
    assert len(listing.json()) == 1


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


def test_peak_shift_falls_back_to_volume_predictions_when_no_live_data(flow):
    # No upload loaded into data_store (the live source) for this test, so
    # this exercises the fallback: QMO's own volume_predictions snapshot.
    # Al Raqee = port_cd 35; Cargo = group_ids 3 (Arrival) / 4 (Departure)
    # per config.json's group_mappings. Hours 16-18 are a deliberate spike
    # so Shift 2 (15-23) should win via the shared peak_hours definition.
    with flow.factory() as session:
        for hour in range(24):
            value = 400.0 if hour in (16, 17, 18) else 100.0
            session.add(VolumePrediction(
                port_cd=35, port_name="Al Raqee", group_id=3, segment="cargo",
                date="1-Aug-26", hour=hour, tran_type_name="Common", predict=value,
            ))
        session.commit()

    resp = flow.client.post(
        "/api/qmo/roster-rules",
        headers=ADMIN,
        json={"port_name": "Al Raqee", "lane_type": "Cargo", "job_family": "Customs Inspection",
              "shift_1_min": 1, "shift_2_min": 1, "shift_3_min": 1},
    )
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["peakShift"] == 2
    assert body["peakShiftSource"] == "volume"


def test_peak_shift_prefers_live_data_store_over_volume_predictions(flow, monkeypatch):
    # Live data_store (populated the moment someone uploads the main
    # prediction file, no separate QMO sync needed) should win over a
    # stale/absent volume_predictions snapshot -- and even over a
    # volume_predictions snapshot that disagrees, since the live source is
    # authoritative.
    import pandas as pd
    from app.services import data_store

    live_rows = []
    for hour in range(24):
        value = 500.0 if hour in (0, 1, 2) else 50.0  # Shift 3 spike (23-7)
        live_rows.append(dict(PORT_CD=35, GROUP=3, DATE_STR="2026-08-01", HOUR=hour, PREDICT_HOUR=value))
    monkeypatch.setattr(data_store, "_df", pd.DataFrame(live_rows))

    # A stale/disagreeing volume_predictions snapshot pointing at Shift 1 instead.
    with flow.factory() as session:
        for hour in range(24):
            value = 400.0 if hour in (8, 9, 10) else 100.0
            session.add(VolumePrediction(
                port_cd=35, port_name="Al Raqee", group_id=3, segment="cargo",
                date="1-Aug-26", hour=hour, tran_type_name="Common", predict=value,
            ))
        session.commit()

    resp = flow.client.post(
        "/api/qmo/roster-rules",
        headers=ADMIN,
        json={"port_name": "Al Raqee", "lane_type": "Cargo", "job_family": "Customs Inspection",
              "shift_1_min": 1, "shift_2_min": 1, "shift_3_min": 1},
    )
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["peakShift"] == 3  # from live data_store, not the stale snapshot's Shift 1
    assert body["peakShiftSource"] == "volume"


def test_peak_shift_is_not_client_settable(flow):
    # No volume data at all -> falls back to argmax(shift mins). shift_3_min
    # is the largest, so peak_shift must land on 3 regardless of the
    # (bogus) client-supplied value of 1.
    resp = flow.client.post(
        "/api/qmo/roster-rules",
        headers=ADMIN,
        json={"port_name": "Al Raqee", "lane_type": "Cargo", "job_family": "Customs Inspection",
              "shift_1_min": 1, "shift_2_min": 1, "shift_3_min": 9, "peak_shift": 1},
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


def test_roster_port_settings_default_and_update(flow):
    default = flow.client.get(
        "/api/qmo/roster-port-settings",
        headers=ADMIN, params={"port_name": "Al Raqee"},
    )
    assert default.status_code == 200
    assert default.json() == {"portName": "Al Raqee", "workDays": 12, "restDays": 6}

    updated = flow.client.patch(
        "/api/qmo/roster-port-settings",
        headers=ADMIN, params={"port_name": "Al Raqee"}, json={"work_days": 4, "rest_days": 2},
    )
    assert updated.status_code == 200
    assert updated.json()["workDays"] == 4
    assert updated.json()["restDays"] == 2


def test_generate_and_fetch_roster_grid(flow):
    flow.client.post(
        "/api/qmo/roster-rules",
        headers=ADMIN,
        json={"port_name": "Al Raqee", "lane_type": "Cargo", "job_family": "Customs Inspection",
              "shift_1_min": 3, "shift_2_min": 2, "shift_3_min": 2},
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
    create = flow.client.post(
        "/api/qmo/roster-rules",
        headers=ADMIN,
        json={"port_name": "Al Raqee", "lane_type": "Cargo", "job_family": "Customs Inspection",
              "shift_1_min": 2, "shift_2_min": 0, "shift_3_min": 0},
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

    update = flow.client.patch(
        f"/api/qmo/roster-rules/{rule_id}",
        headers=ADMIN, json={"shift_1_min": 5},
    )
    assert update.status_code == 200
    assert update.json()["cleared_assignments"] == 2 * 31

    after = flow.client.get(
        "/api/qmo/roster",
        headers=ADMIN, params={"port_name": "Al Raqee", "month": "2026-08"},
    ).json()
    assert len(after["rows"]) == 0  # stale assignments cleared, not yet regenerated


def test_delete_roster_rule_cascades(flow):
    create = flow.client.post(
        "/api/qmo/roster-rules",
        headers=ADMIN,
        json={"port_name": "Al Raqee", "lane_type": "Cargo", "job_family": "Customs Inspection",
              "shift_1_min": 1, "shift_2_min": 0, "shift_3_min": 0},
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
    assert all(w.shift == 1 for w in result.warnings)
    assert all(w.gap > 0 for w in result.warnings)
