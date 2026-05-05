from rased_ingestor.config import Settings
from rased_ingestor.run import process_file

from .conftest import HOURLY_HEADER, HOURLY_ROW, write_csv


def test_dry_run_makes_no_upload(monkeypatch, tmp_path):
    path = write_csv(tmp_path / "hourly.csv", HOURLY_HEADER, HOURLY_ROW)
    settings = Settings(
        incoming_dir=tmp_path,
        processing_dir=tmp_path / "processing",
        archive_dir=tmp_path / "archive",
        rejected_dir=tmp_path / "rejected",
        logs_dir=tmp_path / "logs",
        stability_seconds=0,
        stability_checks=1,
    )

    def fail_upload(*args, **kwargs):
        raise AssertionError("upload should not be called in dry-run")

    monkeypatch.setattr("rased_ingestor.uploader.RasedUploader.upload", fail_upload)
    result = process_file(path, settings=settings, dry_run=True)

    assert result["status"] == "dry-run"
    assert result["would_upload"] is True
    assert path.exists()
    assert not settings.archive_dir.exists()
