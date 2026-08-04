[CmdletBinding()]
param(
    [string]$ComposeFile = ".\docker-compose.yml",
    [string]$BackendImage = "raneemalan/rased-backend:production",
    [string]$DataVolume = "rased-prod-data",
    [string]$BackendService = "production-backend"
)

$ErrorActionPreference = "Stop"

function ConvertFrom-SecureStringPlainText {
    param([Parameter(Mandatory)][Security.SecureString]$SecureValue)

    $pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($SecureValue)
    try {
        return [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer)
    }
    finally {
        [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer)
    }
}

function Read-AdminPassword {
    param([Parameter(Mandatory)][string]$Email)

    while ($true) {
        $first = Read-Host "Temporary password for $Email" -AsSecureString
        $second = Read-Host "Confirm password for $Email" -AsSecureString
        $plainFirst = ConvertFrom-SecureStringPlainText $first
        $plainSecond = ConvertFrom-SecureStringPlainText $second

        try {
            if ($plainFirst -cne $plainSecond) {
                Write-Warning "Passwords do not match. Try again."
                continue
            }
            if ($plainFirst.Length -lt 12) {
                Write-Warning "Use at least 12 characters."
                continue
            }
            return $plainFirst
        }
        finally {
            $plainSecond = $null
        }
    }
}

if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
    throw "Docker is not available in this PowerShell session."
}
if (-not (Test-Path -LiteralPath $ComposeFile)) {
    throw "Compose file not found: $ComposeFile"
}

$users = @(
    [ordered]@{
        email = "nalmahyawi@zatca.gov.sa"
        username = "nalmahyawi"
        name = "Nadia J. Almahyawi"
        role = "admin"
        port_cd = $null
    },
    [ordered]@{
        email = "fhumoud@zatca.gov.sa"
        username = "fhumoud"
        name = "Faisal A. Alhumoud"
        role = "admin"
        port_cd = $null
    },
    [ordered]@{
        email = "falanazi@zatca.gov.sa"
        username = "falanazi"
        name = "Fawaz A. Alanazi"
        role = "admin"
        port_cd = $null
    }
)

foreach ($user in $users) {
    $user.password = Read-AdminPassword $user.email
}

$tempRoot = Join-Path $env:TEMP ("rased-admins-" + [Guid]::NewGuid().ToString("N"))
$payloadPath = Join-Path $tempRoot "admins.json"
$pythonPath = Join-Path $tempRoot "upsert_admins.py"
New-Item -ItemType Directory -Path $tempRoot | Out-Null

$python = @'
from __future__ import annotations

import json
import os
import shutil
from datetime import datetime, timezone
from pathlib import Path

from app.services import auth_store


DATA_DIR = Path("/app/data")
SEED_FILE = DATA_DIR / "auth_users.json"
PAYLOAD_FILE = Path("/tmp/admins.json")


def read_seed() -> list[dict]:
    if not SEED_FILE.exists():
        return []
    parsed = json.loads(SEED_FILE.read_text(encoding="utf-8"))
    if isinstance(parsed, dict):
        parsed = parsed.get("users", [])
    if not isinstance(parsed, list):
        raise RuntimeError("auth_users.json must contain a list or a users array")
    return [item for item in parsed if isinstance(item, dict)]


def backup(path: Path, stamp: str) -> None:
    if path.exists():
        shutil.copy2(path, path.with_name(f"{path.name}.bak-{stamp}"))


payload = json.loads(PAYLOAD_FILE.read_text(encoding="utf-8"))
if not isinstance(payload, list) or not payload:
    raise RuntimeError("No admin accounts supplied")

display_names = {
    "nalmahyawi@zatca.gov.sa": "\u0646\u0627\u062f\u064a\u0629 \u0627\u0644\u0645\u062d\u064a\u0627\u0648\u064a",
    "fhumoud@zatca.gov.sa": "\u0641\u064a\u0635\u0644 \u0627\u0644\u062d\u0645\u0648\u062f",
    "falanazi@zatca.gov.sa": "\u0641\u0648\u0627\u0632 \u0627\u0644\u0639\u0646\u0632\u064a",
}

emails = set()
for record in payload:
    email = str(record.get("email", "")).strip().lower()
    password = str(record.get("password", ""))
    if not email.endswith("@zatca.gov.sa"):
        raise RuntimeError(f"Invalid ZATCA email: {email}")
    if email in emails:
        raise RuntimeError(f"Duplicate email: {email}")
    if len(password) < 12:
        raise RuntimeError(f"Password is too short for {email}")
    record["email"] = email
    record["name"] = display_names[email]
    record["role"] = "admin"
    record["port_cd"] = None
    emails.add(email)

DATA_DIR.mkdir(parents=True, exist_ok=True)
stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
backup(SEED_FILE, stamp)
backup(Path(os.environ["RASED_AUTH_DB_PATH"]), stamp)

existing = read_seed()
new_emails = {record["email"] for record in payload}
new_usernames = {
    str(record.get("username") or record["email"].split("@", 1)[0]).strip().lower()
    for record in payload
}
preserved = [
    item
    for item in existing
    if str(item.get("email", "")).strip().lower() not in new_emails
    and str(item.get("username", "")).strip().lower() not in new_usernames
]

output = {"users": preserved + payload}
temporary = SEED_FILE.with_suffix(".json.tmp")
temporary.write_text(
    json.dumps(output, ensure_ascii=False, indent=2) + "\n",
    encoding="utf-8",
)
os.chmod(temporary, 0o600)
temporary.replace(SEED_FILE)

database = Path(os.environ["RASED_AUTH_DB_PATH"])
if not database.exists():
    raise RuntimeError(f"Production auth database was not found: {database}")

with auth_store._connect() as connection:
    for record in payload:
        username = str(record.get("username") or record["email"].split("@", 1)[0]).strip()
        user_id = auth_store._stable_user_id(record, username, None)
        salt, password_hash = auth_store._hash_password(record["password"])
        existing_user = connection.execute(
            """
            SELECT id FROM users
            WHERE id = ? OR lower(email) = ? OR lower(username) = ?
            """,
            (user_id, record["email"], username.lower()),
        ).fetchone()

        if existing_user:
            connection.execute(
                """
                UPDATE users
                SET email = ?, username = ?, name = ?, role = 'admin', port_cd = NULL,
                    country = '', employee_id = '', password_salt = ?, password_hash = ?
                WHERE id = ?
                """,
                (
                    record["email"],
                    username,
                    str(record.get("name") or username),
                    salt,
                    password_hash,
                    existing_user["id"],
                ),
            )
        else:
            connection.execute(
                """
                INSERT INTO users (
                    id, email, username, name, role, port_cd, country, employee_id,
                    password_salt, password_hash, created_at
                ) VALUES (?, ?, ?, ?, 'admin', NULL, '', '', ?, ?, ?)
                """,
                (
                    user_id,
                    record["email"],
                    username,
                    str(record.get("name") or username),
                    salt,
                    password_hash,
                    datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
                ),
            )
    connection.commit()

for record in payload:
    _, user = auth_store.authenticate(
        record["email"],
        record["password"],
        login_ip="production-admin-bootstrap",
    )
    api_user = user.to_api()
    if api_user["role"] != "admin" or api_user["scope"] != "all":
        raise RuntimeError(f"Incorrect access scope for {record['email']}")
    print(f"verified|{record['email']}|admin|all")
'@

try {
    $payload = $users | ConvertTo-Json -Depth 5
    $utf8NoBom = New-Object System.Text.UTF8Encoding($false)
    [IO.File]::WriteAllText($payloadPath, $payload, $utf8NoBom)
    [IO.File]::WriteAllText($pythonPath, $python, $utf8NoBom)

    docker image inspect $BackendImage | Out-Null
    if ($LASTEXITCODE -ne 0) {
        throw "Production backend image is not present locally: $BackendImage"
    }

    docker volume inspect $DataVolume | Out-Null
    if ($LASTEXITCODE -ne 0) {
        throw "Production data volume was not found: $DataVolume"
    }

    docker run --rm --workdir /app --entrypoint /bin/sh `
        --mount "source=$DataVolume,target=/app/data" `
        --mount "type=bind,source=$payloadPath,target=/tmp/admins.json,readonly" `
        --mount "type=bind,source=$pythonPath,target=/tmp/upsert_admins.py,readonly" `
        --env RASED_DATA_DIR=/app/data `
        --env RASED_AUTH_DB_PATH=/app/data/auth.sqlite3 `
        --env RASED_AUTH_USERS_FILE=/app/data/auth_users.json `
        $BackendImage `
        -lc "PYTHONPATH=/app python /tmp/upsert_admins.py"
    if ($LASTEXITCODE -ne 0) {
        throw "Admin update failed; the production backend was not restarted."
    }

    docker compose -f $ComposeFile up -d --no-deps --force-recreate $BackendService
    if ($LASTEXITCODE -ne 0) {
        throw "Accounts were saved, but production backend recreation failed."
    }

    Write-Host "Production admins were updated and verified:" -ForegroundColor Green
    $users | Select-Object name, email, username, role
}
finally {
    foreach ($user in $users) {
        $user.password = $null
    }
    if (Test-Path -LiteralPath $tempRoot) {
        Remove-Item -LiteralPath $tempRoot -Recurse -Force
    }
}
