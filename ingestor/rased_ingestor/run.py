from __future__ import annotations

import logging
from dataclasses import asdict
from pathlib import Path

from .archive import archive_success, copy_to_processing, reject_file
from .config import Settings
from .file_detector import detect_file
from .file_stability import is_file_stable
from .uploader import RasedUploader
from .validators import SUPPORTED_EXTENSIONS, validate_file

logger = logging.getLogger(__name__)


def iter_candidate_files(incoming_dir: Path) -> list[Path]:
    if not incoming_dir.exists():
        return []
    return sorted(
        p for p in incoming_dir.iterdir()
        if p.is_file() and p.suffix.lower() in SUPPORTED_EXTENSIONS and not p.name.startswith("~$")
    )


def process_file(
    path: Path,
    *,
    settings: Settings,
    expected_type: str | None = None,
    dry_run: bool = False,
) -> dict:
    detected = detect_file(path)
    schema = expected_type or detected.schema
    logger.info("Processing %s detected=%s hint=%s dry_run=%s", path.name, detected.schema, detected.filename_hint, dry_run)

    if not dry_run and not is_file_stable(
        path,
        interval_seconds=settings.stability_seconds,
        checks=settings.stability_checks,
    ):
        rejected = reject_file(path, settings.rejected_dir, "File size was not stable.")
        return {"status": "rejected", "file": str(path), "rejected": str(rejected)}

    if dry_run:
        validation = validate_file(path, expected_type=schema if schema != "unknown" else None)
        result = {
            "status": "dry-run",
            "file": str(path),
            "detected": asdict(detected),
            "validation": asdict(validation),
            "would_upload": bool(validation.valid),
        }
        logger.info("Dry-run result: %s", result)
        return result

    processing_path = copy_to_processing(path, settings.processing_dir)
    try:
        validation = validate_file(processing_path, expected_type=schema if schema != "unknown" else None)
        if not validation.valid:
            rejected = reject_file(path, settings.rejected_dir, "Validation failed.", asdict(validation))
            return {"status": "rejected", "file": str(path), "rejected": str(rejected), "validation": asdict(validation)}

        uploader = RasedUploader(
            settings.api_base,
            settings.request_timeout_seconds,
            auth_token=settings.auth_token,
            admin_email=settings.admin_email,
            admin_password=settings.admin_password,
        )
        upload = uploader.upload(processing_path, validation.schema)
        diagnostics = uploader.diagnose()
        if not upload.ok:
            rejected = reject_file(
                path,
                settings.rejected_dir,
                "Backend upload failed.",
                {"upload": asdict(upload), "diagnostics": {k: asdict(v) for k, v in diagnostics.items()}},
            )
            return {"status": "rejected", "file": str(path), "rejected": str(rejected), "upload": asdict(upload)}

        archived = archive_success(path, settings.archive_dir)
        logger.info("Archived %s to %s", path.name, archived)
        return {
            "status": "archived",
            "file": str(path),
            "archive": str(archived),
            "validation": asdict(validation),
            "upload": asdict(upload),
            "diagnostics": {k: asdict(v) for k, v in diagnostics.items()},
        }
    finally:
        if processing_path.exists():
            processing_path.unlink()


def scan(settings: Settings, *, dry_run: bool = False) -> list[dict]:
    settings.ensure_dirs()
    files = iter_candidate_files(settings.incoming_dir)
    logger.info("Found %s candidate files in %s", len(files), settings.incoming_dir)
    return [process_file(path, settings=settings, dry_run=dry_run) for path in files]


def diagnose(settings: Settings) -> dict:
    uploader = RasedUploader(
        settings.api_base,
        settings.request_timeout_seconds,
        auth_token=settings.auth_token,
        admin_email=settings.admin_email,
        admin_password=settings.admin_password,
    )
    return {name: asdict(result) for name, result in uploader.diagnose().items()}
