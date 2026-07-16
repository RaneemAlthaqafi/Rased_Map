"""SQLite-backed activity telemetry for Rased staging.

This is not a security audit log. It is intentionally small operational
telemetry: meaningful user actions, last activity, adoption by port, and a
bounded recent feed for administrators.
"""
from __future__ import annotations

import json
import os
import sqlite3
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

from ..config import DATA_DIR
from . import auth_store
from .auth_store import AuthUser


ACTIVITY_DB_PATH = Path(os.getenv("RASED_ACTIVITY_DB_PATH", str(DATA_DIR / "activity.sqlite3")))
ACTIVE_MINUTES = int(os.getenv("RASED_ACTIVITY_ACTIVE_MINUTES", "10"))
IDLE_MINUTES = int(os.getenv("RASED_ACTIVITY_IDLE_MINUTES", "30"))
INACTIVE_DAYS = int(os.getenv("RASED_ACTIVITY_INACTIVE_DAYS", "7"))
MAX_LIMIT = 200

EVENT_LABELS_AR = {
    "login": "تسجيل الدخول",
    "logout": "تسجيل الخروج",
    "page_visited": "زيارة صفحة",
    "dashboard_opened": "فتح لوحة راصد",
    "admin_opened": "فتح مركز الإدارة",
    "monitoring_opened": "فتح مراقبة النشاط",
    "filter_changed": "تغيير فلتر",
    "chart_clicked": "النقر على رسم بياني",
    "alert_reviewed": "استعراض تنبيه",
    "manual_resource_added": "تحديث موارد يدوي",
    "resource_uploaded": "رفع بيانات",
    "export_initiated": "بدء تصدير",
    "idle": "خمول",
    "returned_from_idle": "عودة من الخمول",
    "session_expired": "انتهاء الجلسة",
}

INTERNAL_EMAIL_SUFFIX = "@ports.rased.local"
MOJIBAKE_MARKERS = ("╪", "┘", "┬", "├", "┤", "└", "┴", "┐", "┌", "┼", "�")


def _utc_now() -> datetime:
    return datetime.now(timezone.utc)


def _iso(dt: datetime) -> str:
    return dt.astimezone(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")


def _parse_iso(value: str | None) -> datetime | None:
    if not value:
        return None
    try:
        return datetime.fromisoformat(value.replace("Z", "+00:00")).astimezone(timezone.utc)
    except ValueError:
        return None


def _connect() -> sqlite3.Connection:
    ACTIVITY_DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(ACTIVITY_DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn


def init_activity_store() -> None:
    with _connect() as conn:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS activity_events (
                id TEXT PRIMARY KEY,
                occurred_at TEXT NOT NULL,
                user_id TEXT NOT NULL,
                email TEXT NOT NULL,
                username TEXT DEFAULT '',
                name TEXT DEFAULT '',
                role TEXT NOT NULL,
                port_cd INTEGER,
                country TEXT DEFAULT '',
                event_type TEXT NOT NULL,
                event_label TEXT NOT NULL,
                status TEXT DEFAULT '',
                page_path TEXT DEFAULT '',
                module TEXT DEFAULT '',
                session_id TEXT DEFAULT '',
                duration_ms INTEGER,
                metadata_json TEXT DEFAULT '{}',
                ip TEXT DEFAULT '',
                user_agent TEXT DEFAULT ''
            )
            """
        )
        conn.execute("CREATE INDEX IF NOT EXISTS activity_events_time_idx ON activity_events(occurred_at DESC)")
        conn.execute("CREATE INDEX IF NOT EXISTS activity_events_user_time_idx ON activity_events(user_id, occurred_at DESC)")
        conn.execute("CREATE INDEX IF NOT EXISTS activity_events_port_time_idx ON activity_events(port_cd, occurred_at DESC)")
        conn.execute("CREATE INDEX IF NOT EXISTS activity_events_type_time_idx ON activity_events(event_type, occurred_at DESC)")
        conn.commit()


def _user_payload(user: AuthUser) -> dict[str, Any]:
    return {
        "user_id": user.id,
        "email": user.email,
        "username": user.username or "",
        "name": user.name or user.email,
        "role": user.role,
        "port_cd": user.port_cd,
        "country": user.country or "",
    }


def _is_internal_synthetic_email(email: str | None) -> bool:
    return str(email or "").strip().lower().endswith(INTERNAL_EMAIL_SUFFIX)


def _looks_mojibake(value: str | None) -> bool:
    text = str(value or "")
    return any(marker in text for marker in MOJIBAKE_MARKERS)


def _clean_display_name(value: str | None, email: str, username: str = "") -> str:
    text = str(value or "").strip()
    if not text or _looks_mojibake(text):
        return username or email.split("@", 1)[0]
    return text


def record_event(
    *,
    user: AuthUser,
    event_type: str,
    page_path: str = "",
    module: str = "",
    status: str = "",
    port_cd: int | None = None,
    session_id: str = "",
    duration_ms: int | None = None,
    metadata: dict[str, Any] | None = None,
    ip: str = "",
    user_agent: str = "",
    occurred_at: datetime | None = None,
) -> dict[str, Any]:
    init_activity_store()
    event_type = (event_type or "interaction").strip().lower()[:80]
    label = EVENT_LABELS_AR.get(event_type, event_type.replace("_", " "))
    user_data = _user_payload(user)
    effective_port_cd = port_cd if port_cd is not None else user.port_cd
    event = {
        "id": uuid.uuid4().hex,
        "occurred_at": _iso(occurred_at or _utc_now()),
        **user_data,
        "port_cd": effective_port_cd,
        "event_type": event_type,
        "event_label": label,
        "status": (status or "").strip()[:40],
        "page_path": (page_path or "").strip()[:240],
        "module": (module or "").strip()[:80],
        "session_id": (session_id or "").strip()[:120],
        "duration_ms": duration_ms if isinstance(duration_ms, int) and duration_ms >= 0 else None,
        "metadata_json": json.dumps(metadata or {}, ensure_ascii=False, separators=(",", ":"))[:4000],
        "ip": (ip or "").strip()[:80],
        "user_agent": (user_agent or "").strip()[:320],
    }
    with _connect() as conn:
        conn.execute(
            """
            INSERT INTO activity_events (
                id, occurred_at, user_id, email, username, name, role, port_cd,
                country, event_type, event_label, status, page_path, module,
                session_id, duration_ms, metadata_json, ip, user_agent
            ) VALUES (
                :id, :occurred_at, :user_id, :email, :username, :name, :role,
                :port_cd, :country, :event_type, :event_label, :status,
                :page_path, :module, :session_id, :duration_ms,
                :metadata_json, :ip, :user_agent
            )
            """,
            event,
        )
        conn.commit()
    return _event_to_api(event)


def _event_to_api(row: sqlite3.Row | dict[str, Any]) -> dict[str, Any]:
    metadata_raw = row["metadata_json"] if isinstance(row, sqlite3.Row) else row.get("metadata_json", "{}")
    try:
        metadata = json.loads(metadata_raw or "{}")
    except json.JSONDecodeError:
        metadata = {}
    return {
        "id": row["id"],
        "occurred_at": row["occurred_at"],
        "user": {
            "id": row["user_id"],
            "email": row["email"],
            "username": row["username"],
            "name": _clean_display_name(row["name"], row["email"], row["username"]),
            "role": row["role"],
            "port_cd": row["port_cd"],
            "country": row["country"],
        },
        "event_type": row["event_type"],
        "event_label": row["event_label"],
        "status": row["status"],
        "page_path": row["page_path"],
        "module": row["module"],
        "session_id": row["session_id"],
        "duration_ms": row["duration_ms"],
        "metadata": metadata,
    }


def _where_clause(filters: dict[str, Any]) -> tuple[str, list[Any]]:
    clauses: list[str] = []
    args: list[Any] = []
    if filters.get("date_from"):
        clauses.append("occurred_at >= ?")
        args.append(f"{filters['date_from']}T00:00:00Z")
    if filters.get("date_to"):
        clauses.append("occurred_at <= ?")
        args.append(f"{filters['date_to']}T23:59:59Z")
    if filters.get("port_cd") is not None:
        clauses.append("port_cd = ?")
        args.append(int(filters["port_cd"]))
    if filters.get("role"):
        clauses.append("role = ?")
        args.append(filters["role"])
    if filters.get("event_type"):
        clauses.append("event_type = ?")
        args.append(filters["event_type"])
    if filters.get("user"):
        term = f"%{str(filters['user']).lower()}%"
        clauses.append("(lower(email) LIKE ? OR lower(username) LIKE ? OR lower(name) LIKE ?)")
        args.extend([term, term, term])
    return ("WHERE " + " AND ".join(clauses)) if clauses else "", args


def _activity_user_matches_filters(user: AuthUser, filters: dict[str, Any]) -> bool:
    if _is_internal_synthetic_email(user.email):
        return False
    if filters.get("port_cd") is not None and user.port_cd != int(filters["port_cd"]):
        return False
    if filters.get("role") and user.role != filters["role"]:
        return False
    if filters.get("user"):
        term = str(filters["user"]).lower()
        haystack = " ".join([user.email, user.username, user.name]).lower()
        if term not in haystack:
            return False
    return True


def list_events(
    *,
    limit: int = 50,
    cursor: str | None = None,
    filters: dict[str, Any] | None = None,
) -> dict[str, Any]:
    init_activity_store()
    limit = min(MAX_LIMIT, max(1, int(limit or 50)))
    filters = filters or {}
    where, args = _where_clause(filters)
    if cursor:
        where = f"{where} {'AND' if where else 'WHERE'} occurred_at < ?"
        args.append(cursor)
    sql = f"""
        SELECT * FROM activity_events
        {where}
        ORDER BY occurred_at DESC
        LIMIT ?
    """
    args.append(limit + 1)
    with _connect() as conn:
        rows = conn.execute(sql, args).fetchall()
    page = rows[:limit]
    next_cursor = page[-1]["occurred_at"] if len(rows) > limit and page else None
    return {"items": [_event_to_api(row) for row in page], "next_cursor": next_cursor}


def _status_for(last_seen: str | None) -> str:
    dt = _parse_iso(last_seen)
    if dt is None:
        return "inactive"
    age = _utc_now() - dt
    if age <= timedelta(minutes=ACTIVE_MINUTES):
        return "active"
    if age <= timedelta(minutes=IDLE_MINUTES):
        return "idle"
    if age <= timedelta(days=INACTIVE_DAYS):
        return "offline"
    return "inactive"


def _minutes_since(value: str | None) -> int | None:
    dt = _parse_iso(value)
    if dt is None:
        return None
    return max(0, int((_utc_now() - dt).total_seconds() // 60))


def monitoring_snapshot(filters: dict[str, Any] | None = None) -> dict[str, Any]:
    init_activity_store()
    filters = filters or {}
    today = _utc_now().date().isoformat()
    where, args = _where_clause(filters)
    today_filters = {**filters, "date_from": today, "date_to": today}
    today_where, today_args = _where_clause(today_filters)
    last_activity_filters = {
        key: value
        for key, value in filters.items()
        if key not in {"date_from", "date_to", "event_type"}
    }
    last_where, last_args = _where_clause(last_activity_filters)
    with _connect() as conn:
        total_today = conn.execute(
            f"SELECT COUNT(*) AS c FROM activity_events {today_where}",
            today_args,
        ).fetchone()["c"]

        users_period = conn.execute(
            f"""
            SELECT
                user_id, email, username, name, role, port_cd, country,
                MAX(occurred_at) AS last_activity,
                MIN(occurred_at) AS first_activity,
                COUNT(*) AS events_today,
                COUNT(DISTINCT page_path) AS pages_visited,
                SUM(CASE WHEN event_type NOT IN ('login', 'page_visited') THEN 1 ELSE 0 END) AS interactions
            FROM activity_events
            {where}
            GROUP BY user_id, email, username, name, role, port_cd, country
            ORDER BY last_activity DESC
            LIMIT 120
            """,
            args,
        ).fetchall()

        users_lifetime = conn.execute(
            f"""
            SELECT
                user_id,
                MAX(occurred_at) AS last_activity,
                MIN(occurred_at) AS first_activity
            FROM activity_events
            {last_where}
            GROUP BY user_id
            """,
            last_args,
        ).fetchall()

        ports_period = conn.execute(
            f"""
            SELECT
                port_cd,
                MAX(occurred_at) AS last_activity,
                COUNT(*) AS events_today,
                COUNT(DISTINCT user_id) AS users_count
            FROM activity_events
            {where + (' AND ' if where else 'WHERE ') + 'port_cd IS NOT NULL'}
            GROUP BY port_cd
            ORDER BY last_activity DESC
            LIMIT 80
            """,
            args,
        ).fetchall()

        ports_lifetime = conn.execute(
            f"""
            SELECT
                port_cd,
                MAX(occurred_at) AS last_activity
            FROM activity_events
            {last_where + (' AND ' if last_where else 'WHERE ') + 'port_cd IS NOT NULL'}
            GROUP BY port_cd
            """,
            last_args,
        ).fetchall()

        event_types = conn.execute(
            f"""
            SELECT event_type, event_label, COUNT(*) AS count
            FROM activity_events
            {where}
            GROUP BY event_type, event_label
            ORDER BY count DESC
            LIMIT 20
            """,
            args,
        ).fetchall()

        heatmap = conn.execute(
            f"""
            SELECT strftime('%w', occurred_at) AS weekday, strftime('%H', occurred_at) AS hour, COUNT(*) AS count
            FROM activity_events
            {where}
            GROUP BY weekday, hour
            ORDER BY weekday, hour
            """,
            args,
        ).fetchall()

    period_by_user = {row["user_id"]: row for row in users_period}
    lifetime_by_user = {row["user_id"]: row for row in users_lifetime}
    configured_users = [
        user
        for user in auth_store.list_users()
        if _activity_user_matches_filters(user, filters)
    ]
    seen_user_ids = {user.id for user in configured_users}
    for row in users_period:
        if _is_internal_synthetic_email(row["email"]):
            continue
        if row["user_id"] not in seen_user_ids:
            configured_users.append(
                AuthUser(
                    id=row["user_id"],
                    email=row["email"],
                    username=row["username"],
                    name=row["name"],
                    role=row["role"],
                    port_cd=row["port_cd"],
                    country=row["country"],
                )
            )
            seen_user_ids.add(row["user_id"])

    user_items = []
    for user in configured_users:
        period = period_by_user.get(user.id)
        lifetime = lifetime_by_user.get(user.id)
        last_activity = (
            lifetime["last_activity"]
            if lifetime is not None and lifetime["last_activity"]
            else user.last_login_at
        )
        first_activity = (
            lifetime["first_activity"]
            if lifetime is not None and lifetime["first_activity"]
            else user.last_login_at
        )
        status = _status_for(last_activity)
        display_name = _clean_display_name(user.name, user.email, user.username)
        first = _parse_iso(first_activity)
        last = _parse_iso(last_activity)
        duration_min = int((last - first).total_seconds() // 60) if first and last else 0
        user_items.append(
            {
                "user_id": user.id,
                "email": user.email,
                "username": user.username,
                "name": display_name,
                "role": user.role,
                "port_cd": user.port_cd,
                "country": user.country,
                "status": status,
                "last_activity": last_activity,
                "minutes_since_last_activity": _minutes_since(last_activity),
                "session_duration_minutes": max(0, duration_min),
                "pages_visited": period["pages_visited"] if period is not None else 0,
                "events_today": period["events_today"] if period is not None else 0,
                "interaction_score": min(
                    100,
                    int(
                        ((period["interactions"] if period is not None else 0) or 0) * 12
                        + ((period["pages_visited"] if period is not None else 0) or 0) * 4
                    ),
                ),
            }
        )
    user_items.sort(key=lambda item: item["last_activity"] or "", reverse=True)

    status_counts = {key: 0 for key in ("active", "idle", "offline", "inactive")}
    for item in user_items:
        status_counts[item["status"]] = status_counts.get(item["status"], 0) + 1

    period_by_port = {int(row["port_cd"]): row for row in ports_period}
    lifetime_by_port = {int(row["port_cd"]): row for row in ports_lifetime}
    known_port_cds = sorted(
        {
            int(item["port_cd"])
            for item in user_items
            if item["port_cd"] is not None
        }
        | {int(row["port_cd"]) for row in ports_period if row["port_cd"] is not None}
    )
    port_items = []
    for port_cd in known_port_cds:
        period = period_by_port.get(port_cd)
        lifetime = lifetime_by_port.get(port_cd)
        last_activity = (
            lifetime["last_activity"]
            if lifetime is not None and lifetime["last_activity"]
            else None
        )
        port_items.append(
            {
                "port_cd": port_cd,
                "last_activity": last_activity,
                "minutes_since_last_activity": _minutes_since(last_activity),
                "events_today": period["events_today"] if period is not None else 0,
                "online_users": sum(
                    1
                    for user in user_items
                    if user["port_cd"] == port_cd and user["status"] == "active"
                ),
                "users_count": sum(1 for user in user_items if user["port_cd"] == port_cd),
                "health": "active" if _status_for(last_activity) in {"active", "idle"} else "quiet",
            }
        )
    port_items.sort(key=lambda item: item["last_activity"] or "", reverse=True)

    insights = _build_insights(user_items, port_items)
    recent = list_events(limit=50, filters=filters)
    return {
        "generated_at": _iso(_utc_now()),
        "config": {
            "active_minutes": ACTIVE_MINUTES,
            "idle_minutes": IDLE_MINUTES,
            "inactive_days": INACTIVE_DAYS,
        },
        "kpis": {
            "users_online": status_counts.get("active", 0),
            "active_sessions": status_counts.get("active", 0) + status_counts.get("idle", 0),
            "idle_users": status_counts.get("idle", 0),
            "offline_users": status_counts.get("offline", 0) + status_counts.get("inactive", 0),
            "ports_currently_active": sum(1 for item in port_items if item["health"] == "active"),
            "total_events_today": total_today,
        },
        "users": user_items,
        "ports": port_items,
        "event_types": [dict(row) for row in event_types],
        "heatmap": [dict(row) for row in heatmap],
        "recent_events": recent["items"],
        "next_cursor": recent["next_cursor"],
        "insights": insights,
    }


def _build_insights(users: list[dict[str, Any]], ports: list[dict[str, Any]]) -> list[dict[str, str]]:
    insights: list[dict[str, str]] = []
    quiet_ports = [p for p in ports if (p.get("minutes_since_last_activity") or 0) >= 240]
    if quiet_ports:
        port = quiet_ports[0]
        insights.append({
            "severity": "warning",
            "title": f"منفذ {port['port_cd']} بلا نشاط حديث",
            "body": f"آخر نشاط قبل {port['minutes_since_last_activity']} دقيقة.",
        })
    passive_users = [u for u in users if u["events_today"] > 0 and u["interaction_score"] <= 12]
    if passive_users:
        insights.append({
            "severity": "notice",
            "title": "مستخدمون دخلوا دون تفاعل واضح",
            "body": f"{len(passive_users)} حساب لديهم دخول أو زيارة فقط دون إجراءات تشغيلية كافية.",
        })
    if ports:
        top_port = max(ports, key=lambda item: item["events_today"])
        insights.append({
            "severity": "success",
            "title": "أعلى منفذ تفاعلًا اليوم",
            "body": f"منفذ {top_port['port_cd']} سجل {top_port['events_today']} حدثًا.",
        })
    if not insights:
        insights.append({
            "severity": "neutral",
            "title": "النشاط مستقر",
            "body": "لا توجد مؤشرات تشغيلية غير معتادة في النطاق الحالي.",
        })
    return insights[:5]
