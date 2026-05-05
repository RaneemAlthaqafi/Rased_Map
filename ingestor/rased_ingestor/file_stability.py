from __future__ import annotations

import time
from pathlib import Path


def is_file_stable(path: Path, *, interval_seconds: float = 2, checks: int = 2) -> bool:
    if not path.exists() or not path.is_file():
        return False
    previous = path.stat().st_size
    for _ in range(checks):
        time.sleep(interval_seconds)
        if not path.exists() or not path.is_file():
            return False
        current = path.stat().st_size
        if current != previous:
            return False
        previous = current
    return True
