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
    __tablename__ = "employees"

    id = Column(Integer, primary_key=True, autoincrement=True)
    scenario_id = Column(Integer, ForeignKey("scenarios.id"), nullable=False, index=True)
    port_name = Column(String, nullable=False, index=True)
    employee_role = Column(String, nullable=False)
    shift_1 = Column(Integer, nullable=False, default=0)
    shift_2 = Column(Integer, nullable=False, default=0)
    shift_3 = Column(Integer, nullable=False, default=0)

    scenario = relationship("Scenario", back_populates="employees")

    __table_args__ = (
        UniqueConstraint("scenario_id", "port_name", "employee_role", name="uq_scenario_port_role"),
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
    """Staffing policy input for the auto-generated monthly shift roster.

    One row per (port, lane_type, job_family), scoped to the port alone
    (see QMORosterPortSettings docstring for why this isn't scenario-scoped
    like Employee/PortConfig). Unlike Employee's plain per-shift headcounts,
    this feeds a generation algorithm that produces dated, per-employee
    shift assignments (QMORosterAssignment).
    """

    __tablename__ = "qmo_roster_rules"

    id = Column(Integer, primary_key=True, autoincrement=True)
    port_name = Column(String, nullable=False, index=True)
    lane_type = Column(String, nullable=False)
    job_family = Column(String, nullable=False)
    shift_1_min = Column(Integer, nullable=False, default=0)
    shift_2_min = Column(Integer, nullable=False, default=0)
    shift_3_min = Column(Integer, nullable=False, default=0)
    total_employees = Column(Integer, nullable=False, default=0)
    on_leave_min = Column(Integer, nullable=True)
    on_leave_max = Column(Integer, nullable=True)
    without_leave_count = Column(Integer, nullable=True)
    surplus_count = Column(Integer, nullable=False, default=0)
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
