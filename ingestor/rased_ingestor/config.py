from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path


@dataclass(frozen=True)
class Settings:
    api_base: str = os.getenv("RASED_API_BASE", "http://backend:8000").rstrip("/")
    timezone: str = os.getenv("RASED_TIMEZONE", "Asia/Riyadh")
    auth_token: str = os.getenv("RASED_AUTH_TOKEN", "").strip()
    admin_email: str = os.getenv("RASED_ADMIN_EMAIL", "").strip()
    admin_password: str = os.getenv("RASED_ADMIN_PASSWORD", "").strip()
    incoming_dir: Path = Path(os.getenv("RASED_INCOMING_DIR", "/app/incoming"))
    processing_dir: Path = Path(os.getenv("RASED_PROCESSING_DIR", "/app/processing"))
    archive_dir: Path = Path(os.getenv("RASED_ARCHIVE_DIR", "/app/archive"))
    rejected_dir: Path = Path(os.getenv("RASED_REJECTED_DIR", "/app/rejected"))
    logs_dir: Path = Path(os.getenv("RASED_LOGS_DIR", "/app/logs"))
    stability_seconds: float = float(os.getenv("RASED_STABILITY_SECONDS", "2"))
    stability_checks: int = int(os.getenv("RASED_STABILITY_CHECKS", "2"))
    request_timeout_seconds: float = float(os.getenv("RASED_REQUEST_TIMEOUT_SECONDS", "60"))

    def ensure_dirs(self) -> None:
        for path in (
            self.incoming_dir,
            self.processing_dir,
            self.archive_dir,
            self.rejected_dir,
            self.logs_dir,
        ):
            path.mkdir(parents=True, exist_ok=True)
