import sys
from pathlib import Path

import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from app.services import data_store


def test_calendar_can_query_future_month_without_forecast_data(monkeypatch):
    monkeypatch.setattr(data_store, "_events_df", pd.DataFrame([
        {"DATE_STR": "2027-02-14", "COUNTRY": "KSA", "EVENT_NAME": "Future event"},
        {"DATE_STR": "2027-02-15", "COUNTRY": "Other", "EVENT_NAME": "Unrelated"},
        {"DATE_STR": "2026-09-29", "COUNTRY": "KSA", "EVENT_NAME": "Current"},
    ]))
    monkeypatch.setattr(data_store, "PORT_COUNTRY_MAP", {83: ["KSA"]})
    monkeypatch.setattr(data_store, "_df", None)
    rows = data_store.get_events_for_port(83, date_from="2027-02-01", date_to="2027-02-28")
    assert [row["name"] for row in rows] == ["Future event"]
    assert data_store.get_events_for_port(83, date_from="2028-01-01", date_to="2028-01-31") == []
