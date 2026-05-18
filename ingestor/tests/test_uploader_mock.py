from pathlib import Path

import requests

from rased_ingestor.uploader import RasedUploader


class FakeResponse:
    ok = True
    status_code = 200
    text = "ok"

    def __init__(self, body):
        self._body = body

    def json(self):
        return self._body


def test_uploader_sends_correct_endpoint(monkeypatch, tmp_path):
    calls = []

    def fake_post(url, files, timeout, headers=None):
        calls.append((url, files["file"][0], timeout, headers))
        return FakeResponse({"status": "ok"})

    monkeypatch.setattr(requests, "post", fake_post)
    path = Path(tmp_path / "hourly.csv")
    path.write_text("x\n", encoding="utf-8")

    result = RasedUploader("http://backend:8000", 12).upload(path, "hourly")

    assert result.ok
    assert calls == [("http://backend:8000/api/upload", "hourly.csv", 12, {})]


def test_uploader_logs_in_when_credentials_are_present(monkeypatch, tmp_path):
    calls = []

    def fake_post(url, timeout, json=None, files=None, headers=None):
        calls.append((url, json, files["file"][0] if files else None, headers))
        if url.endswith("/api/auth/login"):
            return FakeResponse({"token": "signed-token"})
        return FakeResponse({"status": "ok"})

    monkeypatch.setattr(requests, "post", fake_post)
    path = Path(tmp_path / "aligned.csv")
    path.write_text("x\n", encoding="utf-8")

    result = RasedUploader(
        "http://backend:8000",
        12,
        admin_email="admin@rasid.com",
        admin_password="secret",
    ).upload(path, "aligned")

    assert result.ok
    assert calls == [
        (
            "http://backend:8000/api/auth/login",
            {"email": "admin@rasid.com", "password": "secret"},
            None,
            None,
        ),
        (
            "http://backend:8000/api/upload/aligned",
            None,
            "aligned.csv",
            {"Authorization": "Bearer signed-token"},
        ),
    ]
