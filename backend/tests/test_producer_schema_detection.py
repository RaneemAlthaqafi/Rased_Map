import pandas as pd
import pytest

from app.services.excel_parser import detect_schema


@pytest.mark.parametrize(("columns", "expected"), [
    (["DATE", "PORT_CODE", "GROUP", "SOURCE", "CFE_UPPER", "CFE_LOWER", "PROD_BEST_FORECAST"], "aligned"),
    (["DDATE", "PORT_CD", "GGROUP", "HHOUR", "FF", "total_PREDICT"], "hourly"),
    (["DATE", "PORT_CD", "GROUP", "VOLUME"], "actuals"),
    (["DATETIME", "PORT_CD", "GROUP", "VOLUME"], "hourly_actuals"),
    (["DATE", "PORT_CODE", "GROUP", "ACTUAL", "FORECAST", "CFE_UPPER", "CFE_LOWER", "SCENARIO", "SEVERITY", "ACTION"], "anomaly"),
    (["Date_Start", "Date_End", "Countries", "Event_Name"], "events"),
])
def test_distinct_producer_channels(tmp_path, columns, expected):
    path = tmp_path / "input.csv"
    pd.DataFrame(columns=columns).to_csv(path, index=False)
    assert detect_schema(path) == expected
