from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path

import requests

ENDPOINTS = {
    "actuals": "/api/upload/actuals",
    "hourly": "/api/upload",
    "aligned": "/api/upload/aligned",
    "events": "/api/upload/events",
}


@dataclass(frozen=True)
class UploadResponse:
    ok: bool
    status_code: int
    body: dict | str


class RasedUploader:
    def __init__(self, api_base: str, timeout_seconds: float = 60) -> None:
        self.api_base = api_base.rstrip("/")
        self.timeout_seconds = timeout_seconds

    def upload(self, path: Path, schema: str) -> UploadResponse:
        endpoint = ENDPOINTS[schema]
        url = f"{self.api_base}{endpoint}"
        with path.open("rb") as handle:
            response = requests.post(
                url,
                files={"file": (path.name, handle)},
                timeout=self.timeout_seconds,
            )
        return UploadResponse(response.ok, response.status_code, _response_body(response))

    def get_json(self, endpoint: str) -> UploadResponse:
        response = requests.get(f"{self.api_base}{endpoint}", timeout=self.timeout_seconds)
        return UploadResponse(response.ok, response.status_code, _response_body(response))

    def diagnose(self) -> dict[str, UploadResponse]:
        results = {"health": self.get_json("/api/health")}
        try:
            results["data_quality"] = self.get_json("/api/debug/data-quality")
        except requests.RequestException as exc:
            results["data_quality"] = UploadResponse(False, 0, str(exc))
        return results


def _response_body(response: requests.Response) -> dict | str:
    try:
        return response.json()
    except ValueError:
        return response.text[:2000]
