import pandas as pd
import sqlite3

from app.services import data_store
from app.services.qmo import engine
from app.services.qmo import service
from app.services.qmo.models import Employee, QMORosterRule, Scenario, create_all_tables, get_engine, get_session_factory


def test_qmo_reads_the_same_canonical_volume_rows_as_map(monkeypatch):
    canonical = pd.DataFrame([
        {
            "PORT_CD": 35,
            "PORT_NAME": "Al Raqee",
            "GROUP": 1,
            "DATE_STR": "2026-09-16",
            "HOUR": 8,
            "TOTAL_PREDICT": 125.0,
            "TRAN_TYPE_NAME": "Common",
        },
        {
            "PORT_CD": 44,
            "PORT_NAME": "Al Khafji",
            "GROUP": 1,
            "DATE_STR": "2026-09-16",
            "HOUR": 8,
            "TOTAL_PREDICT": 999.0,
            "TRAN_TYPE_NAME": "Common",
        },
    ])
    monkeypatch.setattr(data_store, "_df", canonical)

    qmo_rows = engine._volume_to_df(session=None, port_name="Al Raqee")

    assert len(qmo_rows) == 1
    assert qmo_rows.iloc[0]["PORT_CD"] == 35
    assert qmo_rows.iloc[0]["DATE"] == "2026-09-16"
    assert qmo_rows.iloc[0]["PREDICT"] == 125.0


def test_qmo_derives_hourly_prediction_from_daily_value_and_ratio(monkeypatch):
    canonical = pd.DataFrame([
        {
            "PORT_CD": 35,
            "PORT_NAME": "Al Raqee",
            "GROUP": 1,
            "DATE_STR": "2026-09-16",
            "HOUR": 9,
            "PREDICTED": 1000.0,
            "RATIO": 0.12,
        }
    ])
    monkeypatch.setattr(data_store, "_df", canonical)

    qmo_rows = engine._volume_to_df(session=None, port_name="Al Raqee")

    assert qmo_rows.iloc[0]["PREDICT"] == 120.0
    assert qmo_rows.iloc[0]["TRAN_TYPE_NAME"] == "Common"


def test_temporary_roster_counts_do_not_change_baseline(tmp_path, monkeypatch):
    db_engine = get_engine(str(tmp_path / "scenario-roster.db"))
    create_all_tables(db_engine)
    factory = get_session_factory(db_engine)
    monkeypatch.setattr(service, "get_session", factory)
    monkeypatch.setattr(data_store, "_df", pd.DataFrame([
        {"PORT_CD": 35, "GROUP": group, "DATE_STR": f"2026-09-{day:02d}",
         "HOUR": hour, "PREDICT_HOUR": 10}
        for day in range(1, 31) for hour in range(24) for group in (1, 2)
    ]))

    with factory() as session:
        baseline = Scenario(is_baseline=True)
        session.add(baseline)
        session.flush()
        session.add(Employee(
            scenario_id=baseline.id, port_name="Al Raqee", lane_type="Passenger",
            employee_role="Inspector", shift_1=10, shift_2=0, shift_3=0, total_employees=10,
            productivity_per_hour=30,
        ))
        rule = QMORosterRule(
            port_name="Al Raqee", lane_type="Passenger", job_family="Inspector",
            surplus_count=0, peak_shift=1,
        )
        session.add(rule)
        session.commit()
        baseline_id, rule_id = baseline.id, rule.id

    service.generate_roster("Al Raqee", "2026-09", overrides={rule_id: {
        "shift_1_min": 6, "shift_2_min": 0, "shift_3_min": 0,
    }})
    grid = service.get_roster_grid("Al Raqee", "2026-09")

    assert len(grid["rows"]) == 10  # Override changes minimums, never the uploaded pool.
    with factory() as session:
        baseline_employee = session.query(Employee).filter_by(scenario_id=baseline_id).one()
        assert baseline_employee.shift_1 == 10


def test_canonical_volume_table_deduplicates_hour_slots(tmp_path, monkeypatch):
    csv_path = tmp_path / "volume.csv"
    csv_path.write_text(
        "PORT_CD,PORT_NAME,GROUP,DATE,HOUR,PREDICT\n"
        "35,Al Raqee,1,2026-09-16,8,100\n"
        "35,Al Raqee,1,2026-09-16,8,125\n",
        encoding="utf-8",
    )
    database = tmp_path / "unified.sqlite3"
    monkeypatch.setattr(data_store, "DATABASE_PATH", database)

    assert data_store.load_qmo_volume_from_disk(csv_path) == 1

    with sqlite3.connect(database) as connection:
        rows = connection.execute(
            'SELECT PREDICT_HOUR FROM volume_forecasts'
        ).fetchall()
        indexes = connection.execute(
            "SELECT name FROM sqlite_master WHERE type='index'"
        ).fetchall()
    assert rows == [(125,)]
    assert ("uq_volume_forecast_slot",) in indexes
