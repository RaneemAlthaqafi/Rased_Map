from __future__ import annotations

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))


def write_csv(path: Path, header: list[str], row: list[object], metadata_rows: list[str] | None = None) -> Path:
    lines = list(metadata_rows or [])
    lines.append(",".join(header))
    lines.append(",".join(str(value) for value in row))
    path.write_text("\n".join(lines) + "\n", encoding="utf-8")
    return path


ACTUALS_HEADER = [
    "SERIES", "PORT_NAME", "PORT_CD", "GROUP", "SEGMENT", "ARRIVAL",
    "DEPARTURE", "LATITUDE", "LONGITUDE", "DATE", "VOLUME",
]
ACTUALS_ROW = ["S1", "Port", 31, 1, "passengers", "A", "D", 24.1, 46.1, "2026-05-01", 100]

HOURLY_HEADER = ["PORT_CD", "DDATE", "HHOUR", "GGROUP", "FF", "RATIO", "total_PREDICT", "PREDICT", "TRAN_TYPE_NAME"]
HOURLY_ROW = [31, "2026-05-01", 5, 1, 240, 0.1, 24, 24, "Regular"]

ALIGNED_HEADER = ["DATE", "PORT_CODE", "GROUP", "SOURCE", "CFE_UPPER", "CFE_LOWER", "PROD_BEST_FORECAST"]
ALIGNED_ROW = ["2026-05-01", 31, 1, "PASSENGER", 120, 80, 100]

EVENTS_HEADER = ["Date", "Day", "Country", "Event_Type", "Event_Behavior", "Event_Name", "Day_Number", "Event_Category_New"]
EVENTS_ROW = ["2026-05-01", "Friday", "KSA", "Major", "Recurring", "Holiday", 1, "Public"]
