from sqlalchemy import (
    Column, Integer, Float, String, Boolean, DateTime, ForeignKey,
    UniqueConstraint, create_engine, event, text,
)
from sqlalchemy.orm import DeclarativeBase, sessionmaker, relationship
from datetime import datetime


class Base(DeclarativeBase):
    pass


class Scenario(Base):
    __tablename__ = "scenarios"

    id = Column(Integer, primary_key=True, autoincrement=True)
    is_baseline = Column(Boolean, default=False, nullable=False)
    owner_user_id = Column(String, nullable=True)
    port_cd = Column(Integer, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)

    port_configs = relationship("PortConfig", back_populates="scenario", cascade="all, delete-orphan")
    employees = relationship("Employee", back_populates="scenario", cascade="all, delete-orphan")
    lanes = relationship("QMOLanes", back_populates="scenario", cascade="all, delete-orphan")
    daily_metrics = relationship("QMODailyMetrics", back_populates="scenario", cascade="all, delete-orphan")
    shift_summaries = relationship("QMOShiftSummary", back_populates="scenario", cascade="all, delete-orphan")


class PortConfig(Base):
    __tablename__ = "port_config"

    id = Column(Integer, primary_key=True, autoincrement=True)
    scenario_id = Column(Integer, ForeignKey("scenarios.id"), nullable=False, index=True)
    port_name = Column(String, nullable=False, index=True)
    lane_type = Column(String, nullable=False)
    direction = Column(String, nullable=False)
    type_track = Column(String, nullable=False)
    stage = Column(String, nullable=False)
    stage_pct = Column(Float, nullable=False)
    num_lanes = Column(Integer, nullable=False)
    process_time_sec = Column(Float, nullable=False)
    max_wait_min = Column(Float, nullable=False)
    lanes_per_employee = Column(Float, nullable=False)
    employee_role = Column(String, nullable=True)

    scenario = relationship("Scenario", back_populates="port_configs")

    __table_args__ = (
        UniqueConstraint(
            "scenario_id", "port_name", "lane_type", "direction", "type_track", "stage",
            name="uq_scenario_port_stage",
        ),
    )


class Employee(Base):
    """Structural staffing headcount. Scenario-scoped (what-if forks copy
    the baseline scenario's rows and can diverge from them). The baseline
    scenario's rows are the one real reference for both QMO's capacity
    calculations and the shift roster -- changed only by an explicit admin
    file upload (resource_upload.replace_resources), never automatically
    and never through direct editing of the baseline scenario itself (see
    the baseline lockout on the employees/port-config PATCH endpoints).

    lane_type is required because the same employee_role can have
    different headcounts per lane type at the same port (confirmed in
    real data, e.g. the same job family with different Cargo vs Passenger
    counts) -- QMO's capacity math and the roster both need that split,
    not a value pooled across lane types.
    """

    __tablename__ = "employees"

    id = Column(Integer, primary_key=True, autoincrement=True)
    scenario_id = Column(Integer, ForeignKey("scenarios.id"), nullable=False, index=True)
    port_name = Column(String, nullable=False, index=True)
    lane_type = Column(String, nullable=False)
    employee_role = Column(String, nullable=False)
    shift_1 = Column(Integer, nullable=False, default=0)
    shift_2 = Column(Integer, nullable=False, default=0)
    shift_3 = Column(Integer, nullable=False, default=0)

    scenario = relationship("Scenario", back_populates="employees")

    __table_args__ = (
        UniqueConstraint(
            "scenario_id", "port_name", "lane_type", "employee_role",
            name="uq_scenario_port_lane_role",
        ),
    )


class QMORosterPortSettings(Base):
    """Work/rest rotation cycle for a specific port.

    Scoped to the port alone, not to a QMO scenario/baseline: a shift
    rotation describes an operational reality at a port, not a "what-if"
    staffing variant the way Employee/PortConfig rows are compared across
    scenarios. The rotation length (e.g. 12 work days / 6 rest days) is
    shared by every job family and lane type at that port.
    """

    __tablename__ = "qmo_roster_port_settings"

    id = Column(Integer, primary_key=True, autoincrement=True)
    port_name = Column(String, nullable=False, index=True)
    work_days = Column(Integer, nullable=False, default=12)
    rest_days = Column(Integer, nullable=False, default=6)
    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    __table_args__ = (
        UniqueConstraint("port_name", name="uq_qmo_roster_port_settings"),
    )


class QMORosterRule(Base):
    """Roster-only staffing policy extras for the auto-generated monthly
    shift roster, keyed by (port, lane_type, job_family) -- scoped to the
    port alone (see QMORosterPortSettings docstring for why this isn't
    scenario-scoped like Employee/PortConfig).

    Structural headcount (how many employees per shift) is NOT stored
    here -- it's read fresh from the baseline scenario's Employee rows,
    joined on (port_name, lane_type, employee_role=job_family), every time
    it's needed (see service._employee_shift_counts). This table only
    holds what Employee has no concept of: surplus headcount, on-leave
    settings, notes, and the derived peak_shift. Confirmed business
    decision: baseline data (and therefore structural headcount) changes
    only via an explicit admin file upload, never via roster edits -- so
    duplicating shift counts here would just reopen the "two places for
    the same number" problem this table was previously part of.

    `productivity_per_hour` is a business-supplied number -- vehicles/hour
    one employee of this job_family is expected to handle for this
    lane_type (Cargo/Passenger) -- entered per (port, lane_type, job_family)
    since that's already this row's granularity. Combined with real traffic
    volume, it drives an advisory suggestion for `surplus_count`
    (see qmo.roster.suggest_surplus); it is never used to auto-write
    surplus_count.
    """

    __tablename__ = "qmo_roster_rules"

    id = Column(Integer, primary_key=True, autoincrement=True)
    port_name = Column(String, nullable=False, index=True)
    lane_type = Column(String, nullable=False)
    job_family = Column(String, nullable=False)
    on_leave_min = Column(Integer, nullable=True)
    on_leave_max = Column(Integer, nullable=True)
    without_leave_count = Column(Integer, nullable=True)
    surplus_count = Column(Integer, nullable=False, default=0)
    productivity_per_hour = Column(Float, nullable=True)
    peak_shift = Column(Integer, nullable=False, default=1)
    notes = Column(String, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    assignments = relationship(
        "QMORosterAssignment", back_populates="rule", cascade="all, delete-orphan"
    )

    __table_args__ = (
        UniqueConstraint(
            "port_name", "lane_type", "job_family",
            name="uq_qmo_roster_rule",
        ),
    )


class QMORosterAssignment(Base):
    """A single generated (employee, day) shift-roster cell."""

    __tablename__ = "qmo_roster_assignments"

    id = Column(Integer, primary_key=True, autoincrement=True)
    rule_id = Column(Integer, ForeignKey("qmo_roster_rules.id"), nullable=False, index=True)
    port_name = Column(String, nullable=False, index=True)
    lane_type = Column(String, nullable=False)
    job_family = Column(String, nullable=False)
    month = Column(String, nullable=False)
    employee_code = Column(String, nullable=False, index=True)
    assigned_shift = Column(Integer, nullable=False)
    date = Column(String, nullable=False)
    code = Column(String, nullable=False)
    status_code = Column(String, nullable=True)
    generated_at = Column(DateTime, default=datetime.utcnow)

    rule = relationship("QMORosterRule", back_populates="assignments")

    __table_args__ = (
        UniqueConstraint(
            "rule_id", "employee_code", "date",
            name="uq_qmo_roster_assignment_day",
        ),
    )


class VolumePrediction(Base):
    __tablename__ = "volume_predictions"

    id = Column(Integer, primary_key=True, autoincrement=True)
    port_cd = Column(Integer, nullable=False, index=True)
    port_name = Column(String, nullable=False, index=True)
    group_id = Column(Integer, nullable=False)
    segment = Column(String, nullable=True)
    date = Column(String, nullable=False)
    hour = Column(Integer, nullable=False)
    tran_type_name = Column(String, nullable=False)
    predict = Column(Float, nullable=False)
    lower = Column(Float, nullable=True)
    upper = Column(Float, nullable=True)
    ratio = Column(Float, nullable=True)

    # Forecast volume is produced by an upstream prediction service and is shared
    # across QMO scenarios. Scenarios edit port capacity/staffing, not demand.
    __table_args__ = (
        UniqueConstraint(
            "port_cd", "group_id", "date", "hour", "tran_type_name",
            name="uq_volume",
        ),
    )


# ---------------------------------------------------------------------------
# QMO Result Tables
# ---------------------------------------------------------------------------
class QMOLanes(Base):
    __tablename__ = "qmo_lanes"

    id = Column(Integer, primary_key=True, autoincrement=True)
    scenario_id = Column(Integer, ForeignKey("scenarios.id"), nullable=False, index=True)
    port_name = Column(String, nullable=False, index=True)
    lane_type = Column(String, nullable=False)
    direction = Column(String, nullable=False)
    stage = Column(String, nullable=False)
    type_track = Column(String, nullable=False)
    date = Column(String, nullable=False)
    shift = Column(String, nullable=False)
    hour = Column(Integer, nullable=False)
    total_volume = Column(Integer)
    stage_volume = Column(Integer)
    peak_factor = Column(Float)
    effective_volume = Column(Integer)
    ideal_lanes_uncapped = Column(Integer)
    ideal_lanes = Column(Integer)
    available_lanes = Column(Integer)
    lanes_to_open = Column(Integer)
    employee_role = Column(String, nullable=True)
    ideal_emp_uncapped = Column(Integer)
    ideal_emp_needed = Column(Integer)
    employees_assigned = Column(Integer)
    available_manpower = Column(Integer)
    employee_constrained = Column(String)
    effective_lanes_per_emp = Column(Float)
    lane_capacity = Column(Integer)
    vehicles_to_wait = Column(Integer)
    vehicles_no_wait = Column(Integer)
    utilization_pct = Column(Float)
    status = Column(String)
    productivity_per_lane = Column(Float)
    productivity_per_employee = Column(Float)
    process_time_sec = Column(Float)
    max_wait_min = Column(Float)
    lanes_per_employee = Column(Float)
    is_weekend = Column(Boolean)
    sustained_peak = Column(String)
    sustained_peak_duration = Column(Integer)
    sustained_peak_start = Column(Integer, nullable=True)
    accumulated_waiting_vehicles = Column(Integer)
    suggested_extra_lanes = Column(Integer)
    suggested_extra_staff = Column(Integer)

    scenario = relationship("Scenario", back_populates="lanes")

    __table_args__ = (
        UniqueConstraint(
            "scenario_id", "port_name", "lane_type", "direction", "type_track",
            "stage", "date", "shift", "hour",
            name="uq_qmo_lanes_result_slot",
        ),
    )


class QMODailyMetrics(Base):
    __tablename__ = "qmo_daily_metrics"

    id = Column(Integer, primary_key=True, autoincrement=True)
    scenario_id = Column(Integer, ForeignKey("scenarios.id"), nullable=False, index=True)
    port_name = Column(String, nullable=False, index=True)
    lane_type = Column(String, nullable=False)
    direction = Column(String, nullable=False)
    type_track = Column(String, nullable=False)
    date = Column(String, nullable=False)
    total_process_time_sec_median = Column(Float)
    total_process_time_sec_mean = Column(Float)
    total_process_time_sec_p90 = Column(Float)
    total_wait_time_sec_median = Column(Float)
    total_wait_time_sec_mean = Column(Float)
    total_wait_time_sec_p90 = Column(Float)
    wait_time_pct_median = Column(Float)
    wait_time_pct_mean = Column(Float)
    wait_time_pct_p90 = Column(Float)

    scenario = relationship("Scenario", back_populates="daily_metrics")

    __table_args__ = (
        UniqueConstraint(
            "scenario_id", "port_name", "lane_type", "direction", "type_track", "date",
            name="uq_qmo_daily_metrics_result_day",
        ),
    )


class QMOShiftSummary(Base):
    __tablename__ = "qmo_shift_summary"

    id = Column(Integer, primary_key=True, autoincrement=True)
    scenario_id = Column(Integer, ForeignKey("scenarios.id"), nullable=False, index=True)
    port_name = Column(String, nullable=False, index=True)
    lane_type = Column(String, nullable=False)
    direction = Column(String, nullable=False)
    date = Column(String, nullable=False)
    shift = Column(String, nullable=False)
    lanes_open = Column(Integer)
    required_lanes = Column(Integer)
    available_lanes = Column(Integer)
    lane_gap = Column(Integer)
    capacity_issue_count = Column(Integer)
    bottleneck_stage = Column(String)
    bottleneck_lane_type = Column(String)
    bottleneck_direction = Column(String)
    bottleneck_required_lanes = Column(Integer)
    bottleneck_available_lanes = Column(Integer)
    bottleneck_lane_gap = Column(Integer)
    employees_assigned = Column(Integer)
    required_staff = Column(Integer)
    available_staff = Column(Integer)
    staff_gap = Column(Integer)
    staff_issue_count = Column(Integer)
    bottleneck_role = Column(String)
    bottleneck_required_staff = Column(Integer)
    bottleneck_available_staff = Column(Integer)
    bottleneck_staff_gap = Column(Integer)
    available_manpower = Column(Float)
    utilization_pct = Column(Float)
    status = Column(String)

    scenario = relationship("Scenario", back_populates="shift_summaries")

    __table_args__ = (
        UniqueConstraint(
            "scenario_id", "port_name", "lane_type", "direction", "date", "shift",
            name="uq_qmo_shift_summary_result_shift",
        ),
    )


# ---------------------------------------------------------------------------
# Database setup
# ---------------------------------------------------------------------------
def get_engine(db_path: str = "qmo.db"):
    engine = create_engine(f"sqlite:///{db_path}", echo=False)

    @event.listens_for(engine, "connect")
    def _enable_sqlite_foreign_keys(dbapi_connection, _connection_record):
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.close()

    return engine


def create_all_tables(engine):
    Base.metadata.create_all(engine)
    _migrate_sqlite_schema(engine)


def _migrate_sqlite_schema(engine):
    """Small SQLite compatibility migration for existing demo databases."""
    if engine.dialect.name != "sqlite":
        return

    with engine.begin() as conn:
        conn.execute(text("DROP TABLE IF EXISTS qmo_vehicle_stage"))
        conn.execute(text("DROP TABLE IF EXISTS qmo_vehicle_level"))

        scenario_cols = {
            row[1]
            for row in conn.execute(text("PRAGMA table_info(scenarios)"))
        }
        if "owner_user_id" not in scenario_cols:
            conn.execute(text("ALTER TABLE scenarios ADD COLUMN owner_user_id VARCHAR"))
        if "port_cd" not in scenario_cols:
            conn.execute(text("ALTER TABLE scenarios ADD COLUMN port_cd INTEGER"))
        conn.execute(text(
            "CREATE INDEX IF NOT EXISTS ix_scenarios_owner_user_id ON scenarios (owner_user_id)"
        ))
        conn.execute(text(
            "CREATE INDEX IF NOT EXISTS ix_scenarios_port_cd ON scenarios (port_cd)"
        ))

        employee_cols = {
            row[1]
            for row in conn.execute(text("PRAGMA table_info(employees)"))
        }
        if employee_cols and "lane_type" not in employee_cols:
            # SQLite can't alter a UNIQUE constraint in place, and the old
            # table's constraint (scenario_id, port_name, employee_role)
            # would reject the duplicated-per-lane-type rows this backfill
            # needs to write -- so rebuild the table under the new schema.
            # Legacy rows had one pooled headcount per role with no
            # lane_type split; there's no lossless way to recover the true
            # split, so each row is duplicated once per lane_type that role
            # appears under in PortConfig for that port (over-counts until
            # the next real upload corrects it -- confirmed acceptable
            # transitional behavior). A role with no matching PortConfig
            # row gets "Unknown" so nothing is silently dropped.
            conn.execute(text("ALTER TABLE employees RENAME TO employees_legacy"))
            conn.execute(text("""
                CREATE TABLE employees (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    scenario_id INTEGER NOT NULL REFERENCES scenarios(id),
                    port_name VARCHAR NOT NULL,
                    lane_type VARCHAR NOT NULL,
                    employee_role VARCHAR NOT NULL,
                    shift_1 INTEGER NOT NULL DEFAULT 0,
                    shift_2 INTEGER NOT NULL DEFAULT 0,
                    shift_3 INTEGER NOT NULL DEFAULT 0,
                    UNIQUE (scenario_id, port_name, lane_type, employee_role)
                )
            """))
            conn.execute(text(
                "CREATE INDEX IF NOT EXISTS ix_employees_scenario_id ON employees (scenario_id)"
            ))
            conn.execute(text(
                "CREATE INDEX IF NOT EXISTS ix_employees_port_name ON employees (port_name)"
            ))

            legacy_rows = conn.execute(text(
                "SELECT id, scenario_id, port_name, employee_role, shift_1, shift_2, shift_3 "
                "FROM employees_legacy"
            )).fetchall()
            for emp_id, scenario_id, port_name, role, s1, s2, s3 in legacy_rows:
                lane_types = [
                    r[0] for r in conn.execute(text(
                        "SELECT DISTINCT lane_type FROM port_config "
                        "WHERE scenario_id = :sid AND port_name = :port AND employee_role = :role"
                    ), {"sid": scenario_id, "port": port_name, "role": role}).fetchall()
                ]
                if not lane_types:
                    lane_types = ["Unknown"]
                for lt in lane_types:
                    conn.execute(text("""
                        INSERT OR IGNORE INTO employees
                            (scenario_id, port_name, lane_type, employee_role, shift_1, shift_2, shift_3)
                        VALUES (:sid, :port, :lt, :role, :s1, :s2, :s3)
                    """), {"sid": scenario_id, "port": port_name, "lt": lt, "role": role, "s1": s1, "s2": s2, "s3": s3})

            conn.execute(text("DROP TABLE employees_legacy"))

        shift_cols = {
            row[1]
            for row in conn.execute(text("PRAGMA table_info(qmo_shift_summary)"))
        }
        if "date" not in shift_cols:
            conn.execute(text("ALTER TABLE qmo_shift_summary ADD COLUMN date VARCHAR"))
        shift_additions = {
            "required_lanes": "INTEGER",
            "available_lanes": "INTEGER",
            "lane_gap": "INTEGER",
            "required_staff": "INTEGER",
            "available_staff": "INTEGER",
            "staff_gap": "INTEGER",
            "capacity_issue_count": "INTEGER",
            "bottleneck_stage": "VARCHAR",
            "bottleneck_lane_type": "VARCHAR",
            "bottleneck_direction": "VARCHAR",
            "bottleneck_required_lanes": "INTEGER",
            "bottleneck_available_lanes": "INTEGER",
            "bottleneck_lane_gap": "INTEGER",
            "staff_issue_count": "INTEGER",
            "bottleneck_role": "VARCHAR",
            "bottleneck_required_staff": "INTEGER",
            "bottleneck_available_staff": "INTEGER",
            "bottleneck_staff_gap": "INTEGER",
        }
        for column, sql_type in shift_additions.items():
            if column not in shift_cols:
                conn.execute(text(
                    f"ALTER TABLE qmo_shift_summary ADD COLUMN {column} {sql_type}"
                ))

        lane_cols = {
            row[1]
            for row in conn.execute(text("PRAGMA table_info(qmo_lanes)"))
        }
        if "available_lanes" not in lane_cols:
            conn.execute(text("ALTER TABLE qmo_lanes ADD COLUMN available_lanes INTEGER"))

        conn.execute(text("""
            DELETE FROM qmo_lanes
            WHERE id NOT IN (
                SELECT MIN(id)
                FROM qmo_lanes
                GROUP BY scenario_id, port_name, lane_type, direction, type_track,
                         stage, date, shift, hour
            )
        """))
        conn.execute(text("""
            DELETE FROM qmo_daily_metrics
            WHERE id NOT IN (
                SELECT MIN(id)
                FROM qmo_daily_metrics
                GROUP BY scenario_id, port_name, lane_type, direction, type_track, date
            )
        """))
        conn.execute(text("""
            DELETE FROM qmo_shift_summary
            WHERE id NOT IN (
                SELECT MIN(id)
                FROM qmo_shift_summary
                GROUP BY scenario_id, port_name, lane_type, direction,
                         COALESCE(date, ''), shift
            )
        """))

        conn.execute(text("""
            CREATE UNIQUE INDEX IF NOT EXISTS uq_qmo_lanes_result_slot
            ON qmo_lanes (
                scenario_id, port_name, lane_type, direction, type_track,
                stage, date, shift, hour
            )
        """))
        conn.execute(text("""
            CREATE UNIQUE INDEX IF NOT EXISTS uq_qmo_daily_metrics_result_day
            ON qmo_daily_metrics (
                scenario_id, port_name, lane_type, direction, type_track, date
            )
        """))
        conn.execute(text("""
            CREATE UNIQUE INDEX IF NOT EXISTS uq_qmo_shift_summary_result_shift
            ON qmo_shift_summary (
                scenario_id, port_name, lane_type, direction, date, shift
            )
        """))
        conn.execute(text("""
            CREATE INDEX IF NOT EXISTS ix_qmo_shift_result_lookup
            ON qmo_shift_summary (scenario_id, port_name, date, shift)
        """))
        conn.execute(text("""
            CREATE INDEX IF NOT EXISTS ix_qmo_lanes_result_lookup
            ON qmo_lanes (scenario_id, port_name, date, hour)
        """))

        roster_rule_cols = {
            row[1]
            for row in conn.execute(text("PRAGMA table_info(qmo_roster_rules)"))
        }
        if "productivity_per_hour" not in roster_rule_cols:
            conn.execute(text("ALTER TABLE qmo_roster_rules ADD COLUMN productivity_per_hour FLOAT"))

        conn.execute(text("""
            CREATE UNIQUE INDEX IF NOT EXISTS uq_qmo_roster_port_settings
            ON qmo_roster_port_settings (port_name)
        """))
        conn.execute(text("""
            CREATE UNIQUE INDEX IF NOT EXISTS uq_qmo_roster_rule
            ON qmo_roster_rules (port_name, lane_type, job_family)
        """))
        conn.execute(text("""
            CREATE UNIQUE INDEX IF NOT EXISTS uq_qmo_roster_assignment_day
            ON qmo_roster_assignments (rule_id, employee_code, date)
        """))
        conn.execute(text("""
            CREATE INDEX IF NOT EXISTS ix_qmo_roster_assignment_lookup
            ON qmo_roster_assignments (port_name, month)
        """))


def get_session_factory(engine):
    return sessionmaker(bind=engine)
