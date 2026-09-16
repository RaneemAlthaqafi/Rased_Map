"""
Load volume CSV data into SQLite as the baseline scenario.

Port config and staffing no longer import through here -- they go through
`resource_upload.replace_resources()` (validated, atomic, writes
PortConfig + QMORosterRule) instead. See that module's docstring.
"""
import logging
import pathlib

import pandas as pd
from sqlalchemy.orm import Session

from .models import (
    Scenario, VolumePrediction,
    get_engine, create_all_tables, get_session_factory,
)

log = logging.getLogger(__name__)


def _date_for_qmo(val) -> str:
    parsed = pd.to_datetime(val, errors="coerce")
    if pd.isna(parsed):
        return str(val)
    return parsed.strftime("%d-%b-%y")


def import_volume(session: Session, csv_path: str) -> int:
    df = pd.read_csv(csv_path)

    rename = {
        "GGROUP": "GROUP", "DDATE": "DATE", "HHOUR": "HOUR",
        "LLOWER": "LOWER", "UUPPER": "UPPER",
    }
    df = df.rename(columns={k: v for k, v in rename.items() if k in df.columns})

    session.query(VolumePrediction).delete()

    rows = []
    for _, r in df.iterrows():
        rows.append(VolumePrediction(
            port_cd=int(r["PORT_CD"]),
            port_name=r.get("PORT_NAME", ""),
            group_id=int(r["GROUP"]),
            segment=r.get("SEGMENT", None),
            date=_date_for_qmo(r["DATE"]),
            hour=int(r["HOUR"]),
            tran_type_name=r["TRAN_TYPE_NAME"],
            predict=float(r["PREDICT"]),
            lower=float(r["LOWER"]) if pd.notna(r.get("LOWER")) else None,
            upper=float(r["UPPER"]) if pd.notna(r.get("UPPER")) else None,
            ratio=float(r["RATIO"]) if pd.notna(r.get("RATIO")) else None,
        ))

    session.add_all(rows)
    session.commit()
    log.info("Imported %d volume rows", len(rows))
    return len(rows)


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
