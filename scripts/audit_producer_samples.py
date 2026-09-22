"""Read-only producer-file inspection; never uploads or copies source rows."""
from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path
import sys
import sqlite3
import tempfile
import time
from contextlib import closing

import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))
from app.services.excel_parser import detect_schema, parse_excel, parse_actuals, parse_aligned_forecast, parse_events
from app.services.dataset_contract import KEYS
from app.services.dataset_history import merge_dataset
from app.services.scheduled_ingestion import parse_supplement, validate_headers


def inspect(path, verify_storage=False):
    result = {"file": path.name, "sha256": hashlib.sha256(path.read_bytes()).hexdigest()}
    if path.suffix.lower() == ".xlsx":
        book = pd.ExcelFile(path)
        result["sheets"] = book.sheet_names
        frame = pd.read_excel(book)
        result["encoding"] = "XLSX"
    else:
        for encoding in ("utf-8-sig", "cp1256"):
            try:
                frame = pd.read_csv(path, encoding=encoding)
                result["encoding"] = encoding
                break
            except UnicodeDecodeError:
                continue
        else:
            raise ValueError(f"Unsupported encoding: {path.name}")
    result.update(rows=len(frame), columns=list(frame.columns), nulls={k: int(v) for k, v in frame.isna().sum().items() if v})
    result["detected_schema"] = detected = detect_schema(path)
    parsers = {"hourly": ("forecast", parse_excel), "actuals": ("actuals", parse_actuals), "aligned": ("aligned", parse_aligned_forecast), "events": ("events", parse_events)}
    parsers.update({kind: (kind, lambda path, kind=kind: parse_supplement(path, kind)) for kind in ("hourly_actuals", "anomaly")})
    if detected in parsers:
        kind, parser = parsers[detected]
        try:
            validate_headers(path, kind)
            parsed = parser(path)
            result["parsed"] = {"dataset": kind, "rows": len(parsed), "columns": list(parsed.columns), "missing_keys": sorted(set(KEYS[kind]) - set(parsed.columns))}
            if set(KEYS[kind]).issubset(parsed.columns):
                result["parsed"]["duplicate_keys"] = int(parsed.duplicated(list(KEYS[kind])).sum())
            if "DATE_STR" in parsed:
                result["parsed"]["dates"] = [str(parsed.DATE_STR.min()), str(parsed.DATE_STR.max())]
            if verify_storage:
                with tempfile.TemporaryDirectory(prefix="rased-sample-audit-") as temporary:
                    database = Path(temporary) / "audit.sqlite3"
                    started = time.perf_counter()
                    first = merge_dataset(database, "sample_records", kind, parsed, path)
                    second = merge_dataset(database, "sample_records", kind, parsed, path)
                    with closing(sqlite3.connect(database)) as connection:
                        revisions = connection.execute("SELECT count(*) FROM dataset_revisions").fetchone()[0]
                    result["storage_verification"] = {"rows_first": len(first), "rows_retry": len(second), "revisions_on_identical_retry": revisions, "seconds_two_imports": round(time.perf_counter() - started, 2)}
                    assert len(first) == len(second) and revisions == 0
        except Exception as error:
            result["parser_error"] = str(error)
    return result


if __name__ == "__main__":
    cli = argparse.ArgumentParser()
    cli.add_argument("directory", type=Path)
    cli.add_argument("--output", type=Path, required=True)
    cli.add_argument("--verify-storage", action="store_true")
    args = cli.parse_args()
    report = [inspect(path, args.verify_storage) for path in sorted(args.directory.iterdir()) if path.suffix.lower() in {".csv", ".xlsx"}]
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(report, ensure_ascii=True, indent=2))
