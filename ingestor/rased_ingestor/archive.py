from __future__ import annotations

import json
import shutil
from datetime import datetime
from pathlib import Path


def timestamped_name(path: Path) -> str:
    stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
    return f"{path.stem}.{stamp}{path.suffix}"


def copy_to_processing(source: Path, processing_dir: Path) -> Path:
    processing_dir.mkdir(parents=True, exist_ok=True)
    destination = processing_dir / timestamped_name(source)
    shutil.copy2(source, destination)
    return destination


def archive_success(source: Path, archive_dir: Path) -> Path:
    archive_dir.mkdir(parents=True, exist_ok=True)
    destination = archive_dir / timestamped_name(source)
    shutil.move(str(source), str(destination))
    return destination


def reject_file(source: Path, rejected_dir: Path, reason: str, details: dict | None = None) -> Path:
    rejected_dir.mkdir(parents=True, exist_ok=True)
    destination = rejected_dir / timestamped_name(source)
    if source.exists():
        shutil.move(str(source), str(destination))
    report = destination.with_suffix(destination.suffix + ".failure.json")
    report.write_text(
        json.dumps({"reason": reason, "details": details or {}}, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    return destination
