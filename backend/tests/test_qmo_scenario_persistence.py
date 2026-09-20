import sqlite3
import sys
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from app.services.qmo.engine import create_scenario_from_baseline
from app.services.qmo.models import (
    Employee,
    PortConfig,
    Scenario,
    create_all_tables,
    get_engine,
    get_session_factory,
)


def _port_config(scenario_id: int, port_name: str) -> PortConfig:
    return PortConfig(
        scenario_id=scenario_id,
        port_name=port_name,
        lane_type="Passenger",
        direction="Arrival",
        type_track="Common",
        stage="Inspection",
        stage_pct=100,
        num_lanes=4,
        process_time_sec=60,
        max_wait_min=15,
        lanes_per_employee=1,
        employee_role="Inspector",
    )


def test_existing_sqlite_scenario_table_is_migrated_without_data_loss(tmp_path):
    db_path = tmp_path / "legacy-qmo.db"
    with sqlite3.connect(db_path) as connection:
        connection.execute(
            "CREATE TABLE scenarios ("
            "id INTEGER PRIMARY KEY AUTOINCREMENT, "
            "is_baseline BOOLEAN NOT NULL, "
            "created_at DATETIME)"
        )
        connection.execute(
            "INSERT INTO scenarios (is_baseline, created_at) VALUES (1, CURRENT_TIMESTAMP)"
        )

    engine = get_engine(str(db_path))
    create_all_tables(engine)

    with sqlite3.connect(db_path) as connection:
        columns = {row[1] for row in connection.execute("PRAGMA table_info(scenarios)")}
        baseline_count = connection.execute(
            "SELECT COUNT(*) FROM scenarios WHERE is_baseline = 1"
        ).fetchone()[0]

    assert {"owner_user_id", "port_cd"}.issubset(columns)
    assert baseline_count == 1


def test_port_scenario_scope_persists_and_copies_only_assigned_port(tmp_path):
    db_path = tmp_path / "qmo.db"
    engine = get_engine(str(db_path))
    create_all_tables(engine)
    session_factory = get_session_factory(engine)

    with session_factory() as session:
        baseline = Scenario(is_baseline=True)
        session.add(baseline)
        session.commit()
        session.add_all(
            [
                _port_config(baseline.id, "Al-Ruqai"),
                _port_config(baseline.id, "Al-Khafji"),
                Employee(
                    scenario_id=baseline.id,
                    port_name="Al-Ruqai",
                    lane_type="Passenger",
                    employee_role="Inspector",
                    shift_1=10,
                    shift_2=11,
                    shift_3=12,
                ),
                Employee(
                    scenario_id=baseline.id,
                    port_name="Al-Khafji",
                    lane_type="Passenger",
                    employee_role="Inspector",
                    shift_1=20,
                    shift_2=21,
                    shift_3=22,
                ),
            ]
        )
        session.commit()

        created = create_scenario_from_baseline(
            session,
            owner_user_id="USER-35",
            port_cd=35,
            port_name="Al-Ruqai",
        )
        scenario_id = created.id

    reopened_engine = get_engine(str(db_path))
    reopened_factory = get_session_factory(reopened_engine)
    with reopened_factory() as session:
        persisted = session.get(Scenario, scenario_id)
        ports = {
            row.port_name
            for row in session.query(PortConfig).filter(PortConfig.scenario_id == scenario_id)
        }
        employee_ports = {
            row.port_name
            for row in session.query(Employee).filter(Employee.scenario_id == scenario_id)
        }

    assert persisted is not None
    assert persisted.owner_user_id == "USER-35"
    assert persisted.port_cd == 35
    assert ports == {"Al-Ruqai"}
    assert employee_ports == {"Al-Ruqai"}
