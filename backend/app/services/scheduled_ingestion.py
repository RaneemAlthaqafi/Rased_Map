"""Producer channels share dashboard loaders and persistent upload history."""
from contextlib import closing
from pathlib import Path
import math
import sqlite3
import threading

import pandas as pd

from ..config import DATABASE_PATH, DATA_DIR, EXCEL_PATH, ACTUALS_PATH, ALIGNED_PATH, EVENTS_PATH
from . import data_store
from .dataset_history import archive_source, merge_dataset
from .excel_parser import detect_schema
from .producer_contract import PRODUCER_COLUMNS

PROTOCOL = "rased-scheduled-ingestion-v1"
_lock = threading.Lock()
CHANNELS = {
    "forecast": ("hourly", EXCEL_PATH, data_store.load_from_disk),
    "actuals": ("actuals", ACTUALS_PATH, data_store.load_actuals_from_disk),
    "aligned": ("aligned", ALIGNED_PATH, data_store.load_aligned_from_disk),
    "events": ("events", EVENTS_PATH, data_store.load_events_from_disk),
}
SUPPLEMENT_TABLES = {"hourly_actuals": "map_hourly_actuals", "anomaly": "map_anomaly_actions"}
# detect_schema() label -> ingestion channel. Manual and scheduled uploads share it.
KIND_BY_SCHEMA = {"hourly": "forecast", "actuals": "actuals", "aligned": "aligned", "events": "events",
                  "hourly_actuals": "hourly_actuals", "anomaly": "anomaly"}


def parse_supplement(path: Path, kind: str) -> pd.DataFrame:
    for encoding in ("utf-8-sig", "cp1256"):
        try:
            frame = pd.read_csv(path, encoding=encoding)
            break
        except UnicodeDecodeError:
            continue
    else:
        raise ValueError("CSV must use UTF-8 or Windows-1256")
    frame.columns = [str(column).strip() for column in frame.columns]
    frame = frame.rename(columns={"PORT_CODE": "PORT_CD"})
    required = {"PORT_CD", "GROUP"}
    required |= {"DATETIME", "VOLUME"} if kind == "hourly_actuals" else {"DATE", "FORECAST", "EXPECTED", "ACTUAL", "SCENARIO", "SEVERITY", "ACTION"}
    if not required.issubset(frame.columns):
        raise ValueError(f"Missing {kind} columns: {sorted(required - set(frame.columns))}")
    if kind == "hourly_actuals":
        raw = frame.DATETIME.astype(str).str.strip()
        dates = pd.to_datetime(raw, format="%d%b%Y:%H:%M:%S", errors="coerce")
        dates = dates.fillna(pd.to_datetime(raw, format="%Y-%m-%d %H:%M:%S", errors="coerce"))
        if dates.isna().any() or dates.dt.minute.ne(0).any() or dates.dt.second.ne(0).any():
            raise ValueError("Hourly DATETIME must be a valid whole-hour local timestamp")
        frame["HOUR"] = dates.dt.hour
        frame = frame.rename(columns={"VOLUME": "ACTUAL"})
        counts = ["ACTUAL"]
    else:
        dates = pd.to_datetime(frame.DATE, format="%Y-%m-%d", errors="raise")
        counts = ["FORECAST", "EXPECTED", "ACTUAL"]
    frame["DATE_STR"] = dates.dt.strftime("%Y-%m-%d")
    for column in ("PORT_CD", "GROUP"):
        values = pd.to_numeric(frame[column], errors="raise")
        if values.isna().any() or (values % 1).ne(0).any():
            raise ValueError(f"{column} must be a whole number")
        frame[column] = values.astype(int)
    for column in counts:
        values = pd.to_numeric(frame[column], errors="raise")
        if values.dropna().lt(0).any() or not values.dropna().map(math.isfinite).all():
            raise ValueError(f"{column} must contain finite nonnegative values")
        if (kind == "hourly_actuals" or column != "ACTUAL") and values.isna().any():
            raise ValueError(f"{column} is required; missing is not zero")
        frame[column] = values
    return frame


def validate_headers(path: Path, kind: str) -> None:
    if path.suffix.lower() == ".xlsx":
        columns = pd.read_excel(path, nrows=0).columns
    else:
        for encoding in ("utf-8-sig", "cp1256"):
            try:
                columns = pd.read_csv(path, nrows=0, encoding=encoding).columns
                break
            except UnicodeDecodeError:
                continue
        else:
            raise ValueError("Unsupported source encoding")
    actual = {str(column).strip().upper() for column in columns}
    approved = {column.upper() for column in PRODUCER_COLUMNS[kind]}
    if actual != approved:
        raise ValueError(f"Producer schema changed: missing={sorted(approved - actual)}, unexpected={sorted(actual - approved)}. Contract review required.")


def detect_kind(path: Path) -> str | None:
    """Channel for a producer file judged by its headers, or None when unrecognised."""
    return KIND_BY_SCHEMA.get(detect_schema(path))


def _archive_previous(kind: str) -> None:
    """Keep the previously published raw file before a newer one replaces it."""
    if kind in CHANNELS:
        base = CHANNELS[kind][1]
        for previous in (base.with_suffix(".csv"), base.with_suffix(".xlsx")):
            if previous.is_file():
                archive_source(previous, DATA_DIR / "upload-history" / "legacy")


def ingest(path: Path, kind: str, strict: bool = True) -> int:
    """Store one producer file in its channel: merge into history, archive the
    source and publish the raw file. ``strict`` additionally enforces the approved
    header contract and schema identity (unattended scheduled uploads). Manual
    admin uploads pass ``strict=False`` so parser aliases still apply, while the
    merge, archive and revision rules stay identical."""
    if strict:
        validate_headers(path, kind)
        expected = CHANNELS[kind][0] if kind in CHANNELS else kind
        if detect_schema(path) != expected:
            raise ValueError(f"Expected {expected}; source headers identify {detect_schema(path)}")
    with _lock:
        _archive_previous(kind)
        if kind in CHANNELS:
            _, base, loader = CHANNELS[kind]
            rows = loader(path)
            target = base.with_suffix(path.suffix.lower())
        else:
            frame = parse_supplement(path, kind)
            merge_dataset(DATABASE_PATH, SUPPLEMENT_TABLES[kind], kind, frame, path)
            rows = len(frame)
            target = DATA_DIR / f"{kind}.csv"
        path.replace(target)
        return rows


def ingest_any(path: Path, expected: str | None = None, strict: bool = False) -> tuple[str, int]:
    """Detect the channel from the headers and ingest. An unrecognised file falls
    back to ``expected`` (the admin slot it was dropped in) so that channel's parser
    reports the missing columns; with no slot it is rejected."""
    kind = detect_kind(path)
    if kind is None:
        if expected is None:
            raise ValueError("Unrecognised file: its headers match none of the six producer datasets "
                             "(daily actuals, hourly actuals, daily forecast, hourly forecast, anomaly actions, events)")
        kind = expected
    return kind, ingest(path, kind, strict=strict)


def status() -> dict:
    latest = {}
    if DATABASE_PATH.exists():
        with closing(sqlite3.connect(DATABASE_PATH)) as conn:
            if conn.execute("SELECT 1 FROM sqlite_master WHERE name='dataset_imports'").fetchone():
                for row in conn.execute("SELECT dataset,source_sha256,imported_at,total_rows FROM dataset_imports WHERE id IN (SELECT max(id) FROM dataset_imports GROUP BY dataset)"):
                    latest[row[0]] = dict(sha256=row[1], imported_at=row[2], total_rows=row[3])
    return {"protocol": PROTOCOL, "channels": list(CHANNELS) + list(SUPPLEMENT_TABLES), "latest": latest}


def records(kind: str, port_cd: int, date_from: str, date_to: str, offset: int, limit: int) -> list[dict]:
    table = SUPPLEMENT_TABLES[kind]
    with closing(sqlite3.connect(DATABASE_PATH)) as conn:
        conn.row_factory = sqlite3.Row
        if not conn.execute("SELECT 1 FROM sqlite_master WHERE name=?", (table,)).fetchone():
            return []
        order = "DATE_STR,HOUR" if kind == "hourly_actuals" else "DATE_STR"
        return [dict(row) for row in conn.execute(f'SELECT * FROM "{table}" WHERE PORT_CD=? AND DATE_STR BETWEEN ? AND ? ORDER BY {order},"GROUP" LIMIT ? OFFSET ?', (port_cd, date_from, date_to, limit, offset))]
