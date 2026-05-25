from rased_ingestor.archive import archive_success, reject_file


def test_archive_and_rejected_movement(tmp_path):
    source = tmp_path / "source.csv"
    source.write_text("x\n", encoding="utf-8")
    archived = archive_success(source, tmp_path / "archive")
    assert archived.exists()
    assert not source.exists()

    bad = tmp_path / "bad.csv"
    bad.write_text("bad\n", encoding="utf-8")
    rejected = reject_file(bad, tmp_path / "rejected", "bad schema", {"x": 1})
    assert rejected.exists()
    assert rejected.with_suffix(rejected.suffix + ".failure.json").exists()
    assert not bad.exists()
