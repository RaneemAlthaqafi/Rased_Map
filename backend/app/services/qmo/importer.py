"""
Legacy command-line importer for the canonical shared volume table.

Port config and staffing no longer import through here -- they go through
`resource_upload.replace_resources()` (validated, atomic, writes
PortConfig + QMORosterRule) instead. See that module's docstring.
"""
import logging
import pathlib

from sqlalchemy.orm import Session

from .. import data_store
from .models import (
    Scenario,
    get_engine, create_all_tables, get_session_factory,
)

log = logging.getLogger(__name__)


def import_volume(session: Session, csv_path: str) -> int:
    rows = data_store.load_qmo_volume_from_disk(pathlib.Path(csv_path))
    log.info("Imported %d canonical volume rows", rows)
    return rows


def init_db(db_path: str = "qmo.db", volume_csv: str = None):
    """Seed a fresh QMO database. Port config and staffing are no longer
    seeded here -- upload them via `POST /upload/qmo-resources`
    (resource_upload.replace_resources) once the baseline scenario exists."""
    engine = get_engine(db_path)
    create_all_tables(engine)
    SessionLocal = get_session_factory(engine)
    session = SessionLocal()

    try:
        existing = session.query(Scenario).filter(Scenario.is_baseline == True).first()
        if existing:
            log.info("Baseline scenario already exists (id=%d), skipping import", existing.id)
            return engine

        baseline = Scenario(is_baseline=True)
        session.add(baseline)
        session.commit()
        log.info("Created baseline scenario (id=%d)", baseline.id)

        if volume_csv and pathlib.Path(volume_csv).exists():
            import_volume(session, volume_csv)
    finally:
        session.close()

    return engine


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    init_db(volume_csv="../test/real_volume_sample.csv")
