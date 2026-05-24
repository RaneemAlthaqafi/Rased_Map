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
    def __init__(
        self,
        api_base: str,
        timeout_seconds: float = 60,
        *,
        auth_token: str = "",
        admin_email: str = "",
        admin_password: str = "",
    ) -> None:
        self.api_base = api_base.rstrip("/")
        self.timeout_seconds = timeout_seconds
        self.auth_token = auth_token.strip()
        self.admin_email = admin_email.strip()
        self.admin_password = admin_password

    def _login(self) -> str:
        if self.auth_token:
            return self.auth_token
        if not self.admin_email or not self.admin_password:
            return ""
        response = requests.post(
            f"{self.api_base}/api/auth/login",
            json={"email": self.admin_email, "password": self.admin_password},
            timeout=self.timeout_seconds,
        )
        if not response.ok:
            return ""
        body = _response_body(response)
        if isinstance(body, dict):
            token = body.get("token")
            if isinstance(token, str):
                self.auth_token = token
                return token
        return ""

    def _auth_headers(self) -> dict[str, str]:
        token = self._login()
        return {"Authorization": f"Bearer {token}"} if token else {}

    def upload(self, path: Path, schema: str) -> UploadResponse:
        endpoint = ENDPOINTS[schema]
        url = f"{self.api_base}{endpoint}"
        with path.open("rb") as handle:
            response = requests.post(
                url,
                files={"file": (path.name, handle)},
                headers=self._auth_headers(),
                timeout=self.timeout_seconds,
            )
        return UploadResponse(response.ok, response.status_code, _response_body(response))

    def get_json(self, endpoint: str) -> UploadResponse:
        response = requests.get(
            f"{self.api_base}{endpoint}",
            headers=self._auth_headers(),
            timeout=self.timeout_seconds,
        )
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
