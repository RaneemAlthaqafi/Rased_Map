from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path

from .validators import detect_schema


@dataclass(frozen=True)
class DetectedFile:
    path: Path
    schema: str
    filename_hint: str


def filename_hint(path: Path) -> str:
    name = path.name.lower()
    if any(token in name for token in ("dailyactuals", "actuals", "daily")):
        return "actuals"
    if any(token in name for token in ("hourly", "hour", "predictions")):
        return "hourly"
    if any(token in name for token in ("aligned", "forecast", "prediction")):
        return "aligned"
    if any(token in name for token in ("events", "holidays")):
        return "events"
    return "unknown"


def detect_file(path: Path) -> DetectedFile:
    schema = detect_schema(path)
    return DetectedFile(path=path, schema=schema, filename_hint=filename_hint(path))
