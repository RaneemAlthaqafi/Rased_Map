from __future__ import annotations

import sys
from pathlib import Path

import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from app.services.excel_parser import parse_events  # noqa: E402


def test_events_parser_preserves_join_country_and_ar_display_labels(tmp_path):
    path = tmp_path / "events.xlsx"
    pd.DataFrame([
        {
            "Date_Start": "2026-06-17",
            "Date_End": "2026-06-18",
            "Category": "School",
            "Category_AR": "\u062a\u0639\u0644\u064a\u0645",
            "Event_Name": "End-of-Year 2025-26",
            "Event_Name_AR": "\u0646\u0647\u0627\u064a\u0629 \u0627\u0644\u0639\u0627\u0645 2025-26",
            "Countries": "SA, KW",
            "Countries_AR": "\u0627\u0644\u0633\u0639\u0648\u062f\u064a\u0629\u060c \u0627\u0644\u0643\u0648\u064a\u062a",
            "Notes": "Arabic labels are already supplied by the master file.",
        },
    ]).to_excel(path, index=False)

    events = parse_events(path)

    assert set(events["DATE_STR"]) == {"2026-06-17", "2026-06-18"}
    assert set(events["COUNTRY"]) == {"KSA", "Kuwait"}
    assert set(events["EVENT_CATEGORY"]) == {"School"}
    assert set(events["EVENT_CATEGORY_AR"]) == {"\u062a\u0639\u0644\u064a\u0645"}

    kuwait = events[events["COUNTRY"] == "Kuwait"].iloc[0]
    assert kuwait["COUNTRY_AR"] == "\u0627\u0644\u0643\u0648\u064a\u062a"
    assert kuwait["EVENT_NAME"] == "End-of-Year 2025-26"
    assert kuwait["EVENT_NAME_AR"] == "\u0646\u0647\u0627\u064a\u0629 \u0627\u0644\u0639\u0627\u0645 2025-26"
