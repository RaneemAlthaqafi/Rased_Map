"""Exercise the real Windows runner against an isolated HTTP server, not Rased."""
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import threading
import time
from datetime import datetime, timedelta, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import pytest


@pytest.mark.skipif(sys.platform != "win32", reason="Windows DPAPI / PowerShell integration")
def test_runner_retries_only_failed_environment(tmp_path):
    if datetime.now(timezone(timedelta(hours=3))).hour < 10:
        pytest.skip("Runner correctly blocks all writes before 10:00 Riyadh")
    root = tmp_path / "task"
    source = tmp_path / "share"
    root.mkdir(); source.mkdir()
    path = source / "table_PORT_VOLUME_DAILY_V2_updated.csv"
    data = b"DATE,PORT_CD,GROUP,VOLUME\n2026-09-20,83,1,2\n"
    path.write_bytes(data)
    os.utime(path, (time.time() - 300, time.time() - 300))
    digest = hashlib.sha256(data).hexdigest()
    latest = {}
    uploads = {"staging": 0, "production": 0}
    failures = {"production": True}

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def reply(self, code, body):
            payload = json.dumps(body).encode()
            self.send_response(code)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(payload)))
            self.end_headers(); self.wfile.write(payload)

        def do_GET(self):
            environment = self.path.split("/")[1]
            self.reply(200, {"protocol": "rased-scheduled-ingestion-v1", "channels": ["actuals"], "latest": latest.get(environment, {})})

        def do_POST(self):
            self.rfile.read(int(self.headers.get("Content-Length", 0)))
            environment = self.path.split("/")[1]
            if self.path.endswith("/login"):
                self.reply(200, {"token": "fixture-token", "user": {"role": "admin"}})
            elif failures.get(environment):
                self.reply(503, {"detail": "temporary fixture failure"})
            else:
                assert self.headers["X-Source-Sha256"] == digest
                uploads[environment] += 1
                latest[environment] = {"actuals": {"sha256": digest}}
                self.reply(200, {"status": "ok", "rows": 1, "sha256": digest})

    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    worker = threading.Thread(target=server.serve_forever, daemon=True)
    worker.start()
    try:
        config = {"source": str(source), "environments": [{"name": name, "url": f"http://127.0.0.1:{server.server_port}/{name}", "credential": "test.credential.xml"} for name in uploads], "datasets": [{"kind": "actuals", "pattern": "table_PORT_VOLUME_DAILY_V2_updated*", "frequency": "daily"}]}
        (root / "config.json").write_text(json.dumps(config))
        credential = str(root / "test.credential.xml").replace("'", "''")
        subprocess.run(["powershell.exe", "-NoProfile", "-Command", f"$p=ConvertTo-SecureString 'fixture-password' -AsPlainText -Force; [pscredential]::new('test@example.test',$p) | Export-Clixml -LiteralPath '{credential}'"], check=True, capture_output=True)
        script = Path(__file__).resolve().parents[1] / "automation/Invoke-RasedSync.ps1"
        command = ["powershell.exe", "-NoProfile", "-File", str(script), "-Root", str(root)]
        result = subprocess.run(command, capture_output=True, timeout=60)
        assert result.returncode == 1, result.stdout + result.stderr
        assert uploads == {"staging": 1, "production": 0}, result.stdout + result.stderr
        failures["production"] = False
        for _ in range(2):
            result = subprocess.run(command, capture_output=True, timeout=60)
            assert result.returncode == 0, result.stdout + result.stderr
        assert uploads == {"staging": 1, "production": 1}
        logs = next(root.glob("sync-*.jsonl")).read_text(encoding="utf-8-sig")
        assert "fixture-password" not in logs and "fixture-token" not in logs
    finally:
        server.shutdown(); server.server_close(); worker.join(timeout=5)
