import json
import sqlite3
from concurrent.futures import ThreadPoolExecutor

import pandas as pd
import pytest

from app.services.dataset_history import merge_dataset
from app.services import data_store


def put(tmp_path, rows, kind="actuals", table="map_actuals"):
    frame = pd.DataFrame(rows)
    source = tmp_path / (str(abs(hash(frame.to_json()))) + ".csv")
    frame.to_csv(source, index=False)
    return merge_dataset(tmp_path / "rased.sqlite3", table, kind, frame, source)


def actual(day, port=83, value=10, group=1):
    return dict(DATE_STR=f"2026-09-{day:02}", PORT_CD=port, GROUP=group, ACTUAL=value)


def test_overlap_preserves_old_days_ports_and_groups(tmp_path):
    put(tmp_path, [actual(1), actual(18), actual(18, port=35), actual(18, group=2)])
    merged = put(tmp_path, [actual(18, value=99), actual(21)])
    assert len(merged) == 5
    assert merged.loc[(merged.PORT_CD == 83) & (merged.GROUP == 1) & (merged.DATE_STR == "2026-09-18"), "ACTUAL"].item() == 99
    with sqlite3.connect(tmp_path / "rased.sqlite3") as conn:
        previous = conn.execute("SELECT previous_row FROM dataset_revisions").fetchall()
        assert len(previous) == 1 and json.loads(previous[0][0])["ACTUAL"] == 10
        paths = conn.execute("SELECT archive_path FROM dataset_imports").fetchall()
    from pathlib import Path
    assert all(Path(row[0]).is_file() for row in paths)


def test_restart_and_identical_retry_do_not_duplicate_data(tmp_path, monkeypatch):
    put(tmp_path, [actual(1)])
    put(tmp_path, [actual(1)])
    monkeypatch.setattr(data_store, "DATABASE_PATH", tmp_path / "rased.sqlite3")
    monkeypatch.setattr(data_store, "_actuals_df", None)
    assert data_store.initialize_from_database()["actuals"] == 1
    assert data_store.get_actuals_row_count() == 1
    with sqlite3.connect(tmp_path / "rased.sqlite3") as conn:
        assert conn.execute("SELECT COUNT(*) FROM dataset_revisions").fetchone()[0] == 0


def test_hour_identity_and_zero_update(tmp_path):
    rows = [dict(PORT_CD=83, GROUP=1, DATE_STR="2026-09-20", HOUR=h, PREDICT_HOUR=5) for h in (8, 9)]
    put(tmp_path, rows, "forecast", "volume_forecasts")
    merged = put(tmp_path, [{**rows[0], "PREDICT_HOUR": 0}], "forecast", "volume_forecasts")
    assert len(merged) == 2
    assert merged.loc[merged.HOUR == 8, "PREDICT_HOUR"].item() == 0


def test_same_day_events_remain_distinct(tmp_path):
    event = dict(DATE_STR="2026-09-20", COUNTRY="KSA", EVENT_NAME="Event A", EVENT_CATEGORY="low")
    merged = put(tmp_path, [event, {**event, "EVENT_NAME": "Event B"}], "events", "map_events")
    assert sorted(merged.EVENT_NAME) == ["Event A", "Event B"]
    merged = put(tmp_path, [{**event, "EVENT_CATEGORY": "high"}, {**event, "EVENT_NAME": "Event B"}], "events", "map_events")
    assert len(merged) == 2
    assert merged.loc[merged.EVENT_NAME == "Event A", "EVENT_CATEGORY"].item() == "high"


def test_events_upload_is_a_snapshot_and_archives_removed_events(tmp_path):
    """The events file is the complete current list: an event deleted from the
    file disappears from the dashboard, while traffic datasets keep absent keys."""
    a = dict(DATE_STR="2026-09-20", COUNTRY="KSA", EVENT_NAME="Event A", EVENT_CATEGORY="low")
    b = dict(DATE_STR="2026-09-21", COUNTRY="UAE", EVENT_NAME="Event B", EVENT_CATEGORY="low")
    put(tmp_path, [a, b], "events", "map_events")
    merged = put(tmp_path, [a], "events", "map_events")
    assert merged.EVENT_NAME.tolist() == ["Event A"]
    with sqlite3.connect(tmp_path / "rased.sqlite3") as conn:
        revisions = [json.loads(r[0]) for r in conn.execute("SELECT previous_row FROM dataset_revisions")]
    assert len(revisions) == 1 and revisions[0]["EVENT_NAME"] == "Event B" and revisions[0]["_removed"] is True
    # Identical re-upload changes nothing; traffic datasets still keep absent days.
    assert len(put(tmp_path, [a], "events", "map_events")) == 1
    put(tmp_path, [actual(1), actual(2)])
    assert len(put(tmp_path, [actual(1, value=5)])) == 2


def test_conflicting_rows_rejected_without_changing_history(tmp_path):
    put(tmp_path, [actual(1)])
    with pytest.raises(ValueError, match="Conflicting"):
        put(tmp_path, [actual(1, value=20), actual(1, value=30)])
    with sqlite3.connect(tmp_path / "rased.sqlite3") as conn:
        assert conn.execute("SELECT ACTUAL FROM map_actuals").fetchone()[0] == 10
        assert conn.execute("SELECT COUNT(*) FROM dataset_imports").fetchone()[0] == 1


def test_null_identity_rejected(tmp_path):
    with pytest.raises(ValueError, match="identity"):
        put(tmp_path, [actual(1, port=None)])


def test_transaction_rolls_back_rows_and_revisions(tmp_path):
    put(tmp_path, [actual(1)])
    with sqlite3.connect(tmp_path / "rased.sqlite3") as conn:
        conn.execute("CREATE TRIGGER reject_negative BEFORE UPDATE ON map_actuals WHEN NEW.ACTUAL < 0 BEGIN SELECT RAISE(ABORT, 'negative'); END")
    with pytest.raises(sqlite3.IntegrityError):
        put(tmp_path, [actual(1, value=-1)])
    with sqlite3.connect(tmp_path / "rased.sqlite3") as conn:
        assert conn.execute("SELECT ACTUAL FROM map_actuals").fetchone()[0] == 10
        assert conn.execute("SELECT COUNT(*) FROM dataset_revisions").fetchone()[0] == 0
        assert conn.execute("SELECT COUNT(*) FROM dataset_imports").fetchone()[0] == 1


def test_concurrent_imports_do_not_lose_unrelated_dates(tmp_path):
    put(tmp_path, [actual(1)])
    with ThreadPoolExecutor(max_workers=2) as pool:
        list(pool.map(lambda day: put(tmp_path, [actual(day)]), (2, 3)))
    with sqlite3.connect(tmp_path / "rased.sqlite3") as conn:
        assert conn.execute("SELECT COUNT(*) FROM map_actuals").fetchone()[0] == 3


def test_aligned_does_not_reuse_stale_confidence_band(tmp_path):
    row = dict(PORT_CD=83, GROUP=1, DATE_STR="2026-09-20", PREDICTED=20, CI_UPPER=25)
    put(tmp_path, [row], "aligned", "map_aligned_forecasts")
    merged = put(tmp_path, [{k: (30 if k == "PREDICTED" else v) for k, v in row.items() if k != "CI_UPPER"}], "aligned", "map_aligned_forecasts")
    assert pd.isna(merged.CI_UPPER.item())
    assert merged.PREDICTED.item() == 30
