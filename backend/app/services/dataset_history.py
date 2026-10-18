"""Transactional incremental ingestion and immutable source archives."""
from __future__ import annotations

import hashlib
import json
import os
from pathlib import Path
import shutil
import sqlite3
import tempfile
from contextlib import closing
from datetime import datetime, timezone

import pandas as pd

from .dataset_contract import KEYS, SNAPSHOT, VERSION


def archive_source(path: Path, directory: Path) -> tuple[str, Path]:
    directory.mkdir(parents=True, exist_ok=True)
    with path.open("rb") as handle:
        digest = hashlib.file_digest(handle, "sha256").hexdigest()
    destination = directory / (digest + path.suffix.lower())
    if not destination.exists():
        fd, temporary = tempfile.mkstemp(prefix=".archive-", dir=directory)
        try:
            with os.fdopen(fd, "wb") as target, path.open("rb") as source:
                shutil.copyfileobj(source, target)
                target.flush()
                os.fsync(target.fileno())
            with open(temporary, "rb") as copied:
                if hashlib.file_digest(copied, "sha256").hexdigest() != digest:
                    raise ValueError("Source changed while archiving; retry after export completes")
            os.replace(temporary, destination)
        finally:
            if os.path.exists(temporary):
                os.unlink(temporary)
    return digest, destination


def quote(name: str) -> str:
    return '"' + name.replace('"', '""') + '"'


def _value(value):
    if pd.isna(value):
        return None
    if isinstance(value, (pd.Timestamp, datetime)):
        return value.isoformat()
    return value.item() if hasattr(value, "item") else value


def merge_dataset(database: Path, table: str, kind: str, frame: pd.DataFrame, source: Path) -> pd.DataFrame:
    keys = KEYS[kind]
    if frame.empty:
        raise ValueError("An empty upload cannot replace or clear saved history")
    if not set(keys).issubset(frame.columns) or frame[list(keys)].isna().any().any():
        raise ValueError(f"Missing record identity: {', '.join(keys)}")
    if not frame["DATE_STR"].astype(str).str.fullmatch(r"\d{4}-\d{2}-\d{2}").all():
        raise ValueError("Dates must use YYYY-MM-DD")
    pd.to_datetime(frame["DATE_STR"], format="%Y-%m-%d", errors="raise")
    for column in ("PORT_CD", "GROUP", "HOUR"):
        if column not in keys:
            continue
        values = pd.to_numeric(frame[column], errors="raise")
        if ((values % 1) != 0).any():
            raise ValueError(f"{column} must be a whole number")
        if column == "GROUP" and not values.isin((1, 2, 3, 4)).all():
            raise ValueError("GROUP must be 1, 2, 3 or 4")
        if column == "PORT_CD" and not values.gt(0).all():
            raise ValueError("PORT_CD must be positive")
        if column == "HOUR" and not values.between(0, 23).all():
            raise ValueError("HOUR must be between 0 and 23")
    frame = frame.drop_duplicates().copy()
    if frame.duplicated(list(keys)).any():
        raise ValueError("Conflicting duplicate records in one upload; resolve them before uploading")
    database.parent.mkdir(parents=True, exist_ok=True)
    digest, archived = archive_source(source, database.parent / "upload-history" / kind)
    columns = list(frame.columns)
    index_name = "uq_volume_forecast_slot" if kind == "forecast" else f"uq_{table}_record"
    with closing(sqlite3.connect(database, timeout=60)) as conn, conn:
        conn.execute("PRAGMA foreign_keys=ON")
        conn.execute("BEGIN IMMEDIATE")
        conn.execute("""CREATE TABLE IF NOT EXISTS dataset_imports (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            dataset TEXT NOT NULL, source_sha256 TEXT NOT NULL,
            archive_path TEXT NOT NULL, contract_version TEXT NOT NULL,
            imported_at TEXT NOT NULL, incoming_rows INTEGER NOT NULL,
            total_rows INTEGER NOT NULL
        )""")
        conn.execute("""CREATE TABLE IF NOT EXISTS dataset_revisions (
            id INTEGER PRIMARY KEY AUTOINCREMENT, import_id INTEGER NOT NULL,
            dataset TEXT NOT NULL, record_key TEXT NOT NULL, previous_row TEXT NOT NULL,
            FOREIGN KEY(import_id) REFERENCES dataset_imports(id)
        )""")
        conn.execute("CREATE INDEX IF NOT EXISTS ix_dataset_revisions_key ON dataset_revisions(dataset, record_key)")
        exists = conn.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?", (table,)).fetchone()
        if exists:
            existing = {row[1] for row in conn.execute(f"PRAGMA table_info({quote(table)})")}
            if not set(keys).issubset(existing):
                raise ValueError("Existing dataset lacks canonical keys; migration requires review")
        else:
            existing = set()
        definitions = {}
        for column in columns:
            dtype = frame[column].dtype
            definitions[column] = "INTEGER" if pd.api.types.is_integer_dtype(dtype) else "REAL" if pd.api.types.is_numeric_dtype(dtype) else "TEXT"
        if not exists:
            conn.execute(f"CREATE TABLE {quote(table)} (" + ",".join(f"{quote(c)} {definitions[c]}" for c in columns) + ")")
        else:
            for column in columns:
                if column not in existing:
                    conn.execute(f"ALTER TABLE {quote(table)} ADD COLUMN {quote(column)} {definitions[column]}")
            # New rows are authoritative: never attach an old confidence band
            # or other omitted optional value to a newly supplied measurement.
            for column in sorted(existing - set(columns)):
                frame[column] = None
                columns.append(column)
        try:
            conn.execute(f"CREATE UNIQUE INDEX IF NOT EXISTS {quote(index_name)} ON {quote(table)} ({','.join(map(quote, keys))})")
        except sqlite3.IntegrityError as exc:
            raise ValueError("Existing history contains duplicate keys; review before migration") from exc
        imported_at = datetime.now(timezone.utc).isoformat()
        batch = conn.execute("""INSERT INTO dataset_imports
            (dataset,source_sha256,archive_path,contract_version,imported_at,incoming_rows,total_rows)
            VALUES (?,?,?,?,?,?,0)""", (kind, digest, str(archived), VERSION, imported_at, len(frame))).lastrowid
        where = " AND ".join(f"{quote(k)}=?" for k in keys)
        updates = [c for c in columns if c not in keys]
        action = "DO UPDATE SET " + ",".join(f"{quote(c)}=excluded.{quote(c)}" for c in updates) if updates else "DO NOTHING"
        statement = f"INSERT INTO {quote(table)} ({','.join(map(quote, columns))}) VALUES ({','.join('?' for _ in columns)}) ON CONFLICT ({','.join(map(quote, keys))}) {action}"
        for row in frame.itertuples(index=False, name=None):
            values = dict(zip(columns, map(_value, row)))
            identity = tuple(values[k] for k in keys)
            cursor = conn.execute(f"SELECT * FROM {quote(table)} WHERE {where}", identity)
            old = cursor.fetchone()
            if old is not None:
                previous = dict(zip((c[0] for c in cursor.description), old))
                if all(previous.get(c) == values[c] for c in columns):
                    continue
                conn.execute("INSERT INTO dataset_revisions (import_id,dataset,record_key,previous_row) VALUES (?,?,?,?)",
                             (batch, kind, json.dumps(identity, ensure_ascii=False), json.dumps(previous, ensure_ascii=False)))
            conn.execute(statement, tuple(values.values()))
        if kind in SNAPSHOT:
            # The upload is the complete list: remove what it no longer contains,
            # keeping each removed row in the revision history of this import.
            incoming = {tuple(_value(v) for v in row) for row in frame[list(keys)].itertuples(index=False, name=None)}
            cursor = conn.execute(f"SELECT * FROM {quote(table)}")
            names = [c[0] for c in cursor.description]
            for old in cursor.fetchall():
                previous = dict(zip(names, old))
                identity = tuple(previous[k] for k in keys)
                if identity in incoming:
                    continue
                conn.execute("INSERT INTO dataset_revisions (import_id,dataset,record_key,previous_row) VALUES (?,?,?,?)",
                             (batch, kind, json.dumps(identity, ensure_ascii=False), json.dumps({**previous, "_removed": True}, ensure_ascii=False)))
                conn.execute(f"DELETE FROM {quote(table)} WHERE {where}", identity)
        result = pd.read_sql_query(f"SELECT * FROM {quote(table)}", conn)
        conn.execute("UPDATE dataset_imports SET total_rows=? WHERE id=?", (len(result), batch))
        conn.commit()
    return result
