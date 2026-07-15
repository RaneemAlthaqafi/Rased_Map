from rased_ingestor.file_stability import is_file_stable


def test_file_stability_check(tmp_path):
    path = tmp_path / "stable.csv"
    path.write_text("a,b\n1,2\n", encoding="utf-8")
    assert is_file_stable(path, interval_seconds=0, checks=1)


def test_missing_file_is_not_stable(tmp_path):
    assert not is_file_stable(tmp_path / "missing.csv", interval_seconds=0, checks=1)
