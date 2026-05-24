"""Small SQLite-backed auth store for Rased.

The shape intentionally mirrors Baseer's login flow: seed configured admins,
verify a hashed password, return a signed bearer token, and validate that token
for protected API routes. It stays dependency-free so the staging Docker image
can test auth without adding SQLAlchemy or PyJWT.
"""
from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import secrets
import sqlite3
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

from ..config import DATA_DIR


AUTH_DB_PATH = Path(os.getenv("RASED_AUTH_DB_PATH", str(DATA_DIR / "auth.sqlite3")))
ADMIN_EMAIL = os.getenv("RASED_ADMIN_EMAIL", "admin@rasid.com").strip().lower()
ADMIN_PASSWORD = os.getenv("RASED_ADMIN_PASSWORD", "Admin@123")
ADMIN_NAME = os.getenv("RASED_ADMIN_NAME", "Rased Admin")
AUTH_SECRET = os.getenv("RASED_AUTH_SECRET", "rased-local-auth-secret-change-me")
AUTH_HOURS = int(os.getenv("RASED_AUTH_HOURS", "8"))
PBKDF2_ITERATIONS = 240_000


class AuthError(Exception):
    """Raised when credentials or bearer tokens are invalid."""


@dataclass(frozen=True)
class AuthUser:
    id: str
    email: str
    name: str
    role: str
    last_login_ip: str = ""
    last_login_at: str | None = None

    def to_api(self) -> dict[str, str | None]:
        return {
            "id": self.id,
            "email": self.email,
            "name": self.name,
            "role": self.role,
            "last_login_ip": self.last_login_ip,
            "last_login_at": self.last_login_at,
        }


def _utc_now() -> datetime:
    return datetime.now(timezone.utc)


def _utc_iso() -> str:
    return _utc_now().isoformat().replace("+00:00", "Z")


def _connect() -> sqlite3.Connection:
    AUTH_DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(AUTH_DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn


def _hash_password(password: str, salt: str | None = None) -> tuple[str, str]:
    salt = salt or secrets.token_hex(16)
    digest = hashlib.pbkdf2_hmac(
        "sha256",
        password.encode("utf-8"),
        salt.encode("utf-8"),
        PBKDF2_ITERATIONS,
    ).hex()
    return salt, digest


def _verify_password(password: str, salt: str, expected_hash: str) -> bool:
    _, candidate = _hash_password(password, salt)
    return hmac.compare_digest(candidate, expected_hash)


def init_auth_store() -> None:
    """Create auth tables and seed the configured admin account."""
    with _connect() as conn:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS users (
                id TEXT PRIMARY KEY,
                email TEXT UNIQUE NOT NULL,
                name TEXT NOT NULL,
                role TEXT NOT NULL,
                password_salt TEXT NOT NULL,
                password_hash TEXT NOT NULL,
                last_login_ip TEXT DEFAULT '',
                last_login_at TEXT,
                created_at TEXT NOT NULL
            )
            """
        )
        _seed_admin(conn)
        conn.commit()


def _seed_admin(conn: sqlite3.Connection) -> None:
    if not ADMIN_EMAIL or not ADMIN_PASSWORD:
        raise RuntimeError("RASED_ADMIN_EMAIL and RASED_ADMIN_PASSWORD must be configured")

    salt, password_hash = _hash_password(ADMIN_PASSWORD)
    existing = conn.execute(
        "SELECT id FROM users WHERE lower(email) = ?",
        (ADMIN_EMAIL,),
    ).fetchone()
    if existing:
        conn.execute(
            """
            UPDATE users
            SET name = ?, role = ?, password_salt = ?, password_hash = ?
            WHERE id = ?
            """,
            (ADMIN_NAME, "admin", salt, password_hash, existing["id"]),
        )
        return

    conn.execute(
        """
        INSERT INTO users (
            id, email, name, role, password_salt, password_hash, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?)
        """,
        ("ADMIN-01", ADMIN_EMAIL, ADMIN_NAME, "admin", salt, password_hash, _utc_iso()),
    )


def _row_to_user(row: sqlite3.Row) -> AuthUser:
    return AuthUser(
        id=row["id"],
        email=row["email"],
        name=row["name"],
        role=row["role"],
        last_login_ip=row["last_login_ip"] or "",
        last_login_at=row["last_login_at"],
    )


def authenticate(email: str, password: str, login_ip: str = "") -> tuple[str, AuthUser]:
    """Validate credentials and return a signed bearer token plus user."""
    normalized_email = email.strip().lower()
    if not normalized_email or not password:
        raise AuthError("email and password are required")

    with _connect() as conn:
        row = conn.execute(
            "SELECT * FROM users WHERE lower(email) = ?",
            (normalized_email,),
        ).fetchone()
        if not row or not _verify_password(password, row["password_salt"], row["password_hash"]):
            raise AuthError("Invalid credentials")

        login_at = _utc_iso()
        conn.execute(
            "UPDATE users SET last_login_ip = ?, last_login_at = ? WHERE id = ?",
            (login_ip, login_at, row["id"]),
        )
        conn.commit()

        refreshed = conn.execute("SELECT * FROM users WHERE id = ?", (row["id"],)).fetchone()
        user = _row_to_user(refreshed)
        return create_token(user, login_ip=login_ip, login_at=login_at), user


def _b64url_encode(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _b64url_decode(value: str) -> bytes:
    padding = "=" * (-len(value) % 4)
    return base64.urlsafe_b64decode(value + padding)


def create_token(user: AuthUser, *, login_ip: str, login_at: str) -> str:
    issued_at = _utc_now()
    expires_at = issued_at + timedelta(hours=AUTH_HOURS)
    header = {"alg": "HS256", "typ": "JWT"}
    payload: dict[str, Any] = {
        "sub": user.id,
        "email": user.email,
        "name": user.name,
        "role": user.role,
        "login_ip": login_ip,
        "login_at": login_at,
        "iat": int(issued_at.timestamp()),
        "exp": int(expires_at.timestamp()),
    }
    signing_input = ".".join(
        [
            _b64url_encode(json.dumps(header, separators=(",", ":")).encode("utf-8")),
            _b64url_encode(json.dumps(payload, separators=(",", ":")).encode("utf-8")),
        ]
    )
    signature = hmac.new(
        AUTH_SECRET.encode("utf-8"),
        signing_input.encode("ascii"),
        hashlib.sha256,
    ).digest()
    return f"{signing_input}.{_b64url_encode(signature)}"


def verify_token(token: str) -> AuthUser:
    try:
        header_b64, payload_b64, signature_b64 = token.split(".", 2)
    except ValueError as exc:
        raise AuthError("Invalid token") from exc

    signing_input = f"{header_b64}.{payload_b64}"
    expected = hmac.new(
        AUTH_SECRET.encode("utf-8"),
        signing_input.encode("ascii"),
        hashlib.sha256,
    ).digest()
    try:
        received = _b64url_decode(signature_b64)
    except Exception as exc:
        raise AuthError("Invalid token") from exc
    if not hmac.compare_digest(received, expected):
        raise AuthError("Invalid token")

    try:
        payload = json.loads(_b64url_decode(payload_b64))
    except Exception as exc:
        raise AuthError("Invalid token") from exc

    exp = int(payload.get("exp", 0))
    if exp <= int(_utc_now().timestamp()):
        raise AuthError("Token expired")

    user_id = str(payload.get("sub", ""))
    with _connect() as conn:
        row = conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
    if not row:
        raise AuthError("Invalid token")
    return _row_to_user(row)
