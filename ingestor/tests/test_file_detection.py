from rased_ingestor.file_detector import detect_file, filename_hint

from .conftest import (
    ACTUALS_HEADER,
    ACTUALS_ROW,
    ALIGNED_HEADER,
    ALIGNED_ROW,
    EVENTS_HEADER,
    EVENTS_ROW,
    HOURLY_HEADER,
    HOURLY_ROW,
    write_csv,
)


def test_schema_detection_for_supported_files(tmp_path):
    cases = [
        ("daily_actuals.csv", ACTUALS_HEADER, ACTUALS_ROW, "actuals"),
        ("hourly_predictions.csv", HOURLY_HEADER, HOURLY_ROW, "hourly"),
        ("aligned_forecast.csv", ALIGNED_HEADER, ALIGNED_ROW, "aligned"),
        ("events.csv", EVENTS_HEADER, EVENTS_ROW, "events"),
    ]
    for filename, header, row, expected in cases:
        path = write_csv(tmp_path / filename, header, row)
        detected = detect_file(path)
        assert detected.schema == expected


def test_filename_hint_is_secondary(tmp_path):
    path = write_csv(tmp_path / "daily_but_actually_hourly.csv", HOURLY_HEADER, HOURLY_ROW)
    detected = detect_file(path)
    assert filename_hint(path) == "actuals"
    assert detected.schema == "hourly"
