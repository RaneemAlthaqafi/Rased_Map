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
AUTH_HOURS = int(os.getenv("RASED_AUTH_HOURS", "24"))
AUTH_USERS_FILE = Path(os.getenv("RASED_AUTH_USERS_FILE", str(DATA_DIR / "auth_users.json")))
AUTH_USERS_JSON = os.getenv("RASED_AUTH_USERS_JSON", "").strip()
PBKDF2_ITERATIONS = 240_000
PORT_SCOPED_ROLES = {"operator", "port"}


class AuthError(Exception):
    """Raised when credentials or bearer tokens are invalid."""


@dataclass(frozen=True)
class AuthUser:
    id: str
    email: str
    name: str
    role: str
    username: str = ""
    port_cd: int | None = None
    country: str = ""
    employee_id: str = ""
    last_login_ip: str = ""
    last_login_at: str | None = None

    def to_api(self) -> dict[str, Any]:
        allowed_port_cds = None if self.role == "admin" else ([self.port_cd] if self.port_cd is not None else [])
        return {
            "id": self.id,
            "email": self.email,
            "name": self.name,
            "role": self.role,
            "username": self.username,
            "port_cd": self.port_cd,
            "allowed_port_cds": allowed_port_cds,
            "scope": "all" if self.role == "admin" else "port",
            "country": self.country,
            "employee_id": self.employee_id,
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


def _ensure_column(conn: sqlite3.Connection, table: str, column: str, definition: str) -> None:
    cols = {row["name"] for row in conn.execute(f"PRAGMA table_info({table})").fetchall()}
    if column not in cols:
        conn.execute(f"ALTER TABLE {table} ADD COLUMN {column} {definition}")


def init_auth_store() -> None:
    """Create auth tables and seed configured users.

    Additional users are intentionally read from Docker-managed configuration
    (RASED_AUTH_USERS_FILE or RASED_AUTH_USERS_JSON), not hardcoded in the image.
    The default file path lives inside /app/data so named Docker volumes keep
    credentials across image updates.
    """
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
        _ensure_column(conn, "users", "username", "TEXT DEFAULT ''")
        _ensure_column(conn, "users", "port_cd", "INTEGER")
        _ensure_column(conn, "users", "country", "TEXT DEFAULT ''")
        _ensure_column(conn, "users", "employee_id", "TEXT DEFAULT ''")
        conn.execute(
            """
            CREATE UNIQUE INDEX IF NOT EXISTS users_username_lc_idx
            ON users(lower(username))
            WHERE username IS NOT NULL AND username <> ''
            """
        )
        _seed_admin(conn)
        _seed_configured_users(conn)
        conn.commit()


def _seed_admin(conn: sqlite3.Connection) -> None:
    if not ADMIN_EMAIL or not ADMIN_PASSWORD:
        raise RuntimeError("RASED_ADMIN_EMAIL and RASED_ADMIN_PASSWORD must be configured")

    salt, password_hash = _hash_password(ADMIN_PASSWORD)
    admin_username = ADMIN_EMAIL.split("@", 1)[0]
    existing = conn.execute(
        """
        SELECT id FROM users
        WHERE lower(email) = ?
           OR lower(username) = ?
        """,
        (ADMIN_EMAIL, admin_username.lower()),
    ).fetchone()
    if existing:
        conn.execute(
            """
            UPDATE users
            SET email = ?, username = ?, name = ?, role = ?, port_cd = NULL,
                country = '', employee_id = '', password_salt = ?, password_hash = ?
            WHERE id = ?
            """,
            (ADMIN_EMAIL, admin_username, ADMIN_NAME, "admin", salt, password_hash, existing["id"]),
        )
        return

    conn.execute(
        """
        INSERT INTO users (
            id, email, username, name, role, port_cd, country, employee_id,
            password_salt, password_hash, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            "ADMIN-01",
            ADMIN_EMAIL,
            admin_username,
            ADMIN_NAME,
            "admin",
            None,
            "",
            "",
            salt,
            password_hash,
            _utc_iso(),
        ),
    )


def _normal_text(value: Any) -> str:
    return str(value or "").strip()


def _normal_email(value: Any, username: str) -> str:
    email = _normal_text(value).lower()
    if email:
        return email
    # The schema requires an email. Synthetic internal addresses are never
    # displayed as usernames; they only keep SQLite uniqueness simple.
    return f"{username.lower()}@ports.rased.local"


def _stable_user_id(record: dict[str, Any], username: str, port_cd: int | None) -> str:
    explicit = _normal_text(record.get("id"))
    if explicit:
        return explicit
    raw = f"{username.lower()}|{port_cd if port_cd is not None else 'all'}"
    return f"USER-{hashlib.sha256(raw.encode('utf-8')).hexdigest()[:12].upper()}"


def _seed_password(record: dict[str, Any]) -> str:
    password = _normal_text(record.get("password"))
    if password:
        return password
    employee_id = _normal_text(record.get("employee_id"))
    if employee_id and employee_id.upper() != "NA":
        return employee_id
    return ""


def _load_seed_records() -> list[dict[str, Any]]:
    raw = AUTH_USERS_JSON
    if not raw and AUTH_USERS_FILE.exists():
        raw = AUTH_USERS_FILE.read_text(encoding="utf-8")
    if not raw:
        return []
    try:
        parsed = json.loads(raw)
    except json.JSONDecodeError as exc:
        raise RuntimeError(f"Invalid Rased auth seed JSON: {exc}") from exc
    if isinstance(parsed, dict):
        parsed = parsed.get("users", [])
    if not isinstance(parsed, list):
        raise RuntimeError("Rased auth seed must be a JSON array or {'users': [...]}")
    return [item for item in parsed if isinstance(item, dict)]


def _seed_configured_users(conn: sqlite3.Connection) -> None:
    for record in _load_seed_records():
        username = _normal_text(record.get("username"))
        email_hint = _normal_text(record.get("email"))
        if not username and email_hint:
            username = email_hint.split("@", 1)[0]
        if not username:
            continue

        password = _seed_password(record)
        if not password:
            continue

        port_raw = record.get("port_cd")
        try:
            port_cd = int(port_raw) if port_raw not in (None, "") else None
        except (TypeError, ValueError):
            port_cd = None
        role = _normal_text(record.get("role")) or ("operator" if port_cd is not None else "admin")
        if role != "admin" and port_cd is None:
            continue

        email = _normal_email(record.get("email"), username)
        user_id = _stable_user_id(record, username, port_cd)
        name = _normal_text(record.get("name")) or username
        country = _normal_text(record.get("country"))
        employee_id = _normal_text(record.get("employee_id"))
        salt, password_hash = _hash_password(password)

        existing = conn.execute(
            """
            SELECT id FROM users
            WHERE id = ?
               OR lower(email) = ?
               OR lower(username) = ?
            """,
            (user_id, email.lower(), username.lower()),
        ).fetchone()

        if existing:
            conn.execute(
                """
                UPDATE users
                SET email = ?, username = ?, name = ?, role = ?, port_cd = ?,
                    country = ?, employee_id = ?, password_salt = ?, password_hash = ?
                WHERE id = ?
                """,
                (
                    email,
                    username,
                    name,
                    role,
                    port_cd,
                    country,
                    employee_id,
                    salt,
                    password_hash,
                    existing["id"],
                ),
            )
            continue

        conn.execute(
            """
            INSERT INTO users (
                id, email, username, name, role, port_cd, country, employee_id,
                password_salt, password_hash, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                user_id,
                email,
                username,
                name,
                role,
                port_cd,
                country,
                employee_id,
                salt,
                password_hash,
                _utc_iso(),
            ),
        )


def _row_to_user(row: sqlite3.Row) -> AuthUser:
    return AuthUser(
        id=row["id"],
        email=row["email"],
        name=row["name"],
        role=row["role"],
        username=row["username"] or "",
        port_cd=int(row["port_cd"]) if row["port_cd"] is not None else None,
        country=row["country"] or "",
        employee_id=row["employee_id"] or "",
        last_login_ip=row["last_login_ip"] or "",
        last_login_at=row["last_login_at"],
    )


def authenticate(identifier: str, password: str, login_ip: str = "") -> tuple[str, AuthUser]:
    """Validate username/email credentials and return a signed bearer token."""
    normalized = identifier.strip().lower()
    if not normalized or not password:
        raise AuthError("username/email and password are required")

    with _connect() as conn:
        row = conn.execute(
            """
            SELECT * FROM users
            WHERE lower(email) = ?
               OR lower(username) = ?
            """,
            (normalized, normalized),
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


def list_users() -> list[AuthUser]:
    """Return all configured users from the persistent auth store."""
    init_auth_store()
    with _connect() as conn:
        rows = conn.execute(
            """
            SELECT * FROM users
            ORDER BY
                CASE WHEN role = 'admin' THEN 0 ELSE 1 END,
                port_cd IS NULL,
                port_cd,
                lower(name),
                lower(email)
            """
        ).fetchall()
    return [_row_to_user(row) for row in rows]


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
        "username": user.username,
        "name": user.name,
        "role": user.role,
        "port_cd": user.port_cd,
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


def is_admin(user: AuthUser | None) -> bool:
    return bool(user and user.role == "admin")


def user_allowed_port_cd(user: AuthUser | None) -> int | None:
    if user is None or is_admin(user):
        return None
    return user.port_cd


def user_can_access_port(user: AuthUser | None, port_cd: int | None) -> bool:
    if user is None or is_admin(user):
        return True
    return port_cd is not None and user.port_cd == int(port_cd)
