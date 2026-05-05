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

    def fake_post(url, files, timeout):
        calls.append((url, files["file"][0], timeout))
        return FakeResponse({"status": "ok"})

    monkeypatch.setattr(requests, "post", fake_post)
    path = Path(tmp_path / "hourly.csv")
    path.write_text("x\n", encoding="utf-8")

    result = RasedUploader("http://backend:8000", 12).upload(path, "hourly")

    assert result.ok
    assert calls == [("http://backend:8000/api/upload", "hourly.csv", 12)]
