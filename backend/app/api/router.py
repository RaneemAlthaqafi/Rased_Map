"""
Rased API router — all endpoints.
"""
from __future__ import annotations

import hashlib
import os
import shutil
import tempfile
from datetime import datetime, timezone
from pathlib import Path
from typing import Callable, Literal

from fastapi import APIRouter, Body, File, HTTPException, Query, Request, UploadFile
from fastapi.responses import StreamingResponse

from ..services.excel_parser import detect_schema

from ..config import ACTUALS_PATH, ALIGNED_PATH, EVENTS_PATH, EXCEL_PATH
from ..models.schemas import (
    ActualsUploadResult,
    AlignedUploadResult,
    ActivityEventResponse,
    ActivityListResponse,
    ActivityMonitoringResponse,
    ActivityTrackRequest,
    DailyTraffic,
    EventInfo,
    EventsUploadResult,
    ForecastPoint,
    HeatmapPoint,
    HourlyForecastPoint,
    LoginRequest,
    LoginResponse,
    PortMeta,
    PortSummary,
    QmoAssistantRequest,
    QmoAssistantResponse,
    QmoManualResourcesListResponse,
    QmoManualResourcesRequest,
    QmoManualResourcesResponse,
    QmoResourceBoardResponse,
    QmoLanesUploadResult,
    QmoResourceTableResponse,
    UploadResult,
)
from ..services import activity_store, auth_store, data_store, event_reports, peak_hours, qmo_assistant, qmo_store
from ..services.qmo import roster_export
from ..services.qmo import service as qmo_service

router = APIRouter(prefix="/api", tags=["rased"])


def _current_user(request: Request):
    return getattr(request.state, "current_user", None)


def _require_admin(request: Request) -> None:
    user = _current_user(request)
    # Unit tests often mount the router without the app auth middleware. In the
    # real app every protected /api route has request.state.current_user.
    if user is None:
        return
    if not auth_store.is_admin(user):
        raise HTTPException(status_code=403, detail="Admin access required")


def _scope_port(request: Request, port_cd: int | None) -> int | None:
    user = _current_user(request)
    allowed = auth_store.user_allowed_port_cd(user)
    if allowed is None:
        return port_cd
    if port_cd is not None and int(port_cd) != allowed:
        raise HTTPException(status_code=403, detail="This account can only access its assigned port")
    return allowed


def _assert_port_access(request: Request, port_cd: int) -> None:
    user = _current_user(request)
    if not auth_store.user_can_access_port(user, port_cd):
        raise HTTPException(status_code=403, detail="This account can only access its assigned port")


def _require_qmo_user(request: Request):
    user = _current_user(request)
    if user is None:
        raise HTTPException(status_code=401, detail="Not authenticated")
    return user


def _require_qmo_admin(request: Request):
    user = _require_qmo_user(request)
    if not auth_store.is_admin(user):
        raise HTTPException(status_code=403, detail="Admin access required")
    return user


def _qmo_port_for_request(
    request: Request,
    *,
    port_cd: int | None = None,
    port_name: str | None = None,
    required: bool = True,
) -> tuple[int | None, str | None]:
    user = _require_qmo_user(request)
    requested_cd = port_cd if port_cd is not None else qmo_service.port_code_for_name(port_name)
    allowed_cd = auth_store.user_allowed_port_cd(user)
    if allowed_cd is not None:
        if requested_cd is not None and int(requested_cd) != int(allowed_cd):
            raise HTTPException(status_code=403, detail="This account can only access its assigned port")
        requested_cd = int(allowed_cd)
    resolved_name = qmo_service.port_name_for_code(requested_cd) if requested_cd is not None else port_name
    if port_name and resolved_name and port_name != resolved_name:
        raise HTTPException(status_code=403, detail="QMO port does not match the account scope")
    if required and (requested_cd is None or not resolved_name):
        raise HTTPException(status_code=400, detail="A mapped QMO port is required")
    return requested_cd, resolved_name


def _assert_qmo_scenario_access(
    request: Request,
    scenario_id: int,
    *,
    baseline_only: bool = False,
) -> dict:
    user = _require_qmo_user(request)
    try:
        scenario = qmo_service.scenario_metadata(scenario_id)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    if auth_store.is_admin(user):
        if baseline_only and not scenario["is_baseline"]:
            raise HTTPException(status_code=403, detail="Admin baseline access required")
        return scenario
    if baseline_only or scenario["is_baseline"]:
        raise HTTPException(status_code=403, detail="Admin access required")
    if scenario.get("owner_user_id") != user.id or scenario.get("port_cd") != user.port_cd:
        raise HTTPException(status_code=403, detail="Scenario is outside the account scope")
    return scenario


def _manual_qmo_resources_enabled() -> bool:
    image_tag = os.getenv("RASED_IMAGE_TAG", "").lower()
    return os.getenv("RASED_ENABLE_QMO_MANUAL_RESOURCES") == "1" or "staging" in image_tag


def _assert_manual_qmo_resources_enabled() -> None:
    if not _manual_qmo_resources_enabled():
        raise HTTPException(status_code=404, detail="Manual QMO resource entry is only enabled on staging")


def _activity_monitoring_enabled() -> bool:
    return os.getenv("RASED_ENABLE_ACTIVITY_MONITORING", "1") != "0"


def _assert_activity_monitoring_enabled() -> None:
    if not _activity_monitoring_enabled():
        raise HTTPException(status_code=404, detail="Activity monitoring is only enabled on staging")


def _client_ip(request: Request) -> str:
    forwarded_for = request.headers.get("X-Forwarded-For", "")
    return forwarded_for.split(",", 1)[0].strip() or (request.client.host if request.client else "")


def _record_activity_safely(request: Request, event_type: str, **kwargs) -> None:
    user = _current_user(request)
    if user is None:
        return
    try:
        activity_store.record_event(
            user=user,
            event_type=event_type,
            ip=_client_ip(request),
            user_agent=request.headers.get("User-Agent", ""),
            **kwargs,
        )
    except Exception as exc:
        print(f"[rased] activity event failed: {event_type}: {exc}", flush=True)


def _filter_by_user_port(request: Request, items: list):
    allowed = auth_store.user_allowed_port_cd(_current_user(request))
    if allowed is None:
        return items
    return [item for item in items if int(getattr(item, "port_cd")) == allowed]


def _reject_if_wrong_schema(save_path, expected: str):
    """Run schema-detection on a freshly-saved upload and raise HTTPException
    when the file's schema doesn't match the channel it was uploaded to.

    This protects users from silently inflating/breaking the dashboard by
    dropping (e.g.) an actuals file into the hourly-predictions slot.
    """
    detected = detect_schema(save_path)
    if detected == expected or detected == "unknown":
        return
    raise HTTPException(
        status_code=400,
        detail=(
            f"Schema mismatch: this file looks like a '{detected}' file, "
            f"but the endpoint expects '{expected}'. "
            f"Please upload it to the right slot in the admin portal."
        ),
    )


def _target_upload_path(filename: str | None, default_name: str, base_path: Path) -> Path:
    fname = (filename or default_name).lower()
    return base_path.with_suffix(".csv" if fname.endswith(".csv") else ".xlsx")


async def _validated_upload_replace(
    file: UploadFile,
    *,
    save_path: Path,
    expected_schema: str,
    loader: Callable[[Path], int],
) -> int:
    """Stage an upload, validate/parse it, then atomically publish it.

    This preserves the last known-good on-disk file when a user or ingestor
    uploads the wrong schema or a malformed export.
    """
    save_path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp_name = tempfile.mkstemp(
        prefix=f".{save_path.stem}-upload-",
        suffix=save_path.suffix,
        dir=save_path.parent,
    )
    tmp_path = Path(tmp_name)
    try:
        with open(fd, "wb") as f:
            shutil.copyfileobj(file.file, f)

        _reject_if_wrong_schema(tmp_path, expected=expected_schema)
        # Preserve legacy raw sources before publishing a newer upload.
        from ..services.dataset_history import archive_source
        for previous in (save_path.with_suffix(".csv"), save_path.with_suffix(".xlsx")):
            if previous.is_file():
                archive_source(previous, save_path.parent / "upload-history" / "legacy")
        rows = loader(tmp_path)
        tmp_path.replace(save_path)
        return rows
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Upload rejected: {exc}") from exc
    finally:
        if tmp_path.exists():
            try:
                tmp_path.unlink()
            except OSError:
                pass


# ─── Health ────────────────────────────────────────────────────────────────────

@router.get("/health")
def health():
    qmo_status = qmo_store.qmo_lanes_status()
    return {
        "status": "ok",
        "app": "rased-backend",
        "scheduled_ingestion": "rased-scheduled-ingestion-v1",
        "git_sha": os.getenv("GIT_SHA", "dev"),
        "image_tag": os.getenv("RASED_IMAGE_TAG", "local"),
        "build_date": os.getenv("BUILD_DATE", "unknown"),
        "data_loaded": data_store.is_loaded(),
        "rows": data_store.get_row_count(),
        "has_forecast": data_store.has_forecast_schema(),
        "actuals_loaded": data_store.has_actuals(),
        "actuals_rows": data_store.get_actuals_row_count(),
        "aligned_loaded": data_store.has_aligned(),
        "aligned_rows": data_store.get_aligned_row_count(),
        "events_loaded": data_store.has_events(),
        "events_rows": data_store.get_events_row_count(),
        "qmo_lanes_loaded": qmo_status["loaded"],
        "qmo_lanes_rows": qmo_status["rows"],
        "qmo_lanes_ports": qmo_status["ports_found"],
        "qmo_lanes_date_range": qmo_status["date_range"],
        "qmo_lanes_source": qmo_status["storage_path"],
    }


def _resolve_channel_file(base_path: Path) -> Path | None:
    """Return the on-disk file backing a data channel.

    Uploads may land as either ``.xlsx`` or ``.csv`` (the loader keeps whichever
    is newest — see app/main.py). We mirror that resolution so the freshness
    timestamp matches the file actually loaded into memory.
    """
    candidates = [base_path, base_path.with_suffix(".csv")]
    existing = [p for p in candidates if p.exists()]
    if not existing:
        return None
    return max(existing, key=lambda p: p.stat().st_mtime)


def _channel_status(base_path: Path, *, loaded: bool, rows: int) -> dict:
    """Per-channel freshness descriptor for /api/data-status."""
    path = _resolve_channel_file(base_path)
    last_modified = None
    if path is not None:
        mtime = datetime.fromtimestamp(path.stat().st_mtime, tz=timezone.utc)
        last_modified = mtime.isoformat(timespec="seconds")
    return {
        "loaded": loaded,
        "rows": rows,
        "last_modified": last_modified,
        "source": path.name if path is not None else None,
    }


@router.get("/data-status")
def data_status():
    """Lightweight data-freshness signal for clients (mobile/web).

    Unlike /api/health (boolean loaded flags + row counts), this exposes the
    on-disk last-modified timestamp per channel plus a content-derived
    ``data_version``. Clients show "last updated" and detect staleness by
    comparing ``data_version`` between polls — no rebuild required to surface
    new uploads. Public (no auth) like /api/health; contains no row-level data.
    """
    qmo_status = qmo_store.qmo_lanes_status()
    predictions = _channel_status(
        EXCEL_PATH, loaded=data_store.is_loaded(), rows=data_store.get_row_count()
    )
    actuals = _channel_status(
        ACTUALS_PATH, loaded=data_store.has_actuals(), rows=data_store.get_actuals_row_count()
    )
    aligned = _channel_status(
        ALIGNED_PATH, loaded=data_store.has_aligned(), rows=data_store.get_aligned_row_count()
    )
    events = _channel_status(
        EVENTS_PATH, loaded=data_store.has_events(), rows=data_store.get_events_row_count()
    )
    pred_range = data_store.get_date_range()
    channels = {
        "predictions": {**predictions, "date_range": "–".join(pred_range) if pred_range else None},
        "actuals": actuals,
        "aligned": aligned,
        "events": events,
        "qmo_lanes": {
            "loaded": qmo_status["loaded"],
            "rows": qmo_status["rows"],
            "last_modified": qmo_status.get("last_modified"),
            "source": qmo_status["storage_path"],
            "date_range": qmo_status["date_range"],
        },
    }

    # Stable fingerprint of "what data is currently served": filename + mtime +
    # row count per channel. Any upload changes at least one of these.
    fingerprint = "|".join(
        f"{name}:{c.get('source')}:{c.get('last_modified')}:{c.get('rows')}"
        for name, c in sorted(channels.items())
    )
    data_version = hashlib.sha256(fingerprint.encode("utf-8")).hexdigest()[:16]

    return {
        "status": "ok",
        "data_version": data_version,
        "server_time": datetime.now(tz=timezone.utc).isoformat(timespec="seconds"),
        "any_loaded": any(c["loaded"] for c in channels.values()),
        "channels": channels,
    }


# ─── Auth ────────────────────────────────────────────────────────────────

@router.post("/auth/login", response_model=LoginResponse)
def login(payload: LoginRequest, request: Request):
    login_ip = _client_ip(request)
    try:
        token, user = auth_store.authenticate(payload.email, payload.password, login_ip=login_ip)
    except auth_store.AuthError as exc:
        status = 400 if "required" in str(exc) else 401
        raise HTTPException(status_code=status, detail=str(exc)) from exc
    try:
        activity_store.record_event(
            user=user,
            event_type="login",
            page_path="/login",
            module="auth",
            status="success",
            ip=login_ip,
            user_agent=request.headers.get("User-Agent", ""),
        )
    except Exception as exc:
        print(f"[rased] login activity event failed: {exc}", flush=True)
    return {"token": token, "user": user.to_api()}


@router.get("/auth/me")
def current_user(request: Request):
    user = getattr(request.state, "current_user", None)
    if user is None:
        raise HTTPException(status_code=401, detail="Not authenticated")
    return user.to_api()


# ─── Activity Monitoring ─────────────────────────────────────────────────────

@router.post("/activity/events", response_model=ActivityEventResponse)
def track_activity(payload: ActivityTrackRequest, request: Request):
    """Record one meaningful user activity event.

    This is operational telemetry for staging monitoring, not a security audit
    trail. Keep payloads small and action-oriented.
    """
    _assert_activity_monitoring_enabled()
    user = _current_user(request)
    if user is None:
        raise HTTPException(status_code=401, detail="Not authenticated")
    if payload.port_cd is not None:
        _assert_port_access(request, payload.port_cd)
    return activity_store.record_event(
        user=user,
        event_type=payload.event_type,
        page_path=payload.page_path or "",
        module=payload.module or "",
        status=payload.status or "",
        port_cd=payload.port_cd,
        session_id=payload.session_id or "",
        duration_ms=payload.duration_ms,
        metadata=payload.metadata,
        ip=_client_ip(request),
        user_agent=request.headers.get("User-Agent", ""),
    )


def _activity_filters(
    *,
    date_from: str | None = None,
    date_to: str | None = None,
    port_cd: int | None = None,
    role: str | None = None,
    event_type: str | None = None,
    user: str | None = None,
) -> dict:
    filters: dict = {}
    if date_from:
        filters["date_from"] = date_from
    if date_to:
        filters["date_to"] = date_to
    if port_cd is not None:
        filters["port_cd"] = port_cd
    if role:
        filters["role"] = role
    if event_type:
        filters["event_type"] = event_type
    if user:
        filters["user"] = user
    return filters


@router.get("/activity/events", response_model=ActivityListResponse)
def list_activity_events(
    request: Request,
    date_from: str | None = Query(default=None, pattern=r"^\d{4}-\d{2}-\d{2}$"),
    date_to: str | None = Query(default=None, pattern=r"^\d{4}-\d{2}-\d{2}$"),
    port_cd: int | None = Query(default=None, ge=1),
    role: str | None = Query(default=None, max_length=40),
    event_type: str | None = Query(default=None, max_length=80),
    user: str | None = Query(default=None, max_length=120),
    cursor: str | None = Query(default=None, max_length=40),
    limit: int = Query(default=50, ge=1, le=200),
):
    _assert_activity_monitoring_enabled()
    _require_admin(request)
    return activity_store.list_events(
        limit=limit,
        cursor=cursor,
        filters=_activity_filters(
            date_from=date_from,
            date_to=date_to,
            port_cd=port_cd,
            role=role,
            event_type=event_type,
            user=user,
        ),
    )


@router.get("/activity/monitoring", response_model=ActivityMonitoringResponse)
def activity_monitoring_snapshot(
    request: Request,
    date_from: str | None = Query(default=None, pattern=r"^\d{4}-\d{2}-\d{2}$"),
    date_to: str | None = Query(default=None, pattern=r"^\d{4}-\d{2}-\d{2}$"),
    port_cd: int | None = Query(default=None, ge=1),
    role: str | None = Query(default=None, max_length=40),
    event_type: str | None = Query(default=None, max_length=80),
    user: str | None = Query(default=None, max_length=120),
):
    _assert_activity_monitoring_enabled()
    _require_admin(request)
    return activity_store.monitoring_snapshot(
        filters=_activity_filters(
            date_from=date_from,
            date_to=date_to,
            port_cd=port_cd,
            role=role,
            event_type=event_type,
            user=user,
        )
    )


# ─── Upload ────────────────────────────────────────────────────────────────────

@router.get("/ingestion/status")
def ingestion_status(request: Request):
    if _current_user(request) is None:
        raise HTTPException(401, "Not authenticated")
    _require_admin(request)
    from ..services import scheduled_ingestion
    return scheduled_ingestion.status()


@router.post("/ingestion/{kind}")
def scheduled_upload(request: Request, kind: Literal["forecast", "actuals", "aligned", "events", "hourly_actuals", "anomaly"], file: UploadFile = File(...)):
    if _current_user(request) is None:
        raise HTTPException(401, "Not authenticated")
    _require_admin(request)
    from ..config import DATA_DIR
    from ..services import scheduled_ingestion
    from ..services.dataset_history import archive_source
    suffix = Path(file.filename or "").suffix.lower()
    if suffix not in {".csv", ".xlsx"}:
        raise HTTPException(400, "Only CSV and XLSX uploads are supported")
    fd, name = tempfile.mkstemp(dir=DATA_DIR, prefix=".scheduled-", suffix=suffix)
    path = Path(name)
    try:
        with os.fdopen(fd, "wb") as handle:
            digest = hashlib.sha256()
            size = 0
            while chunk := file.file.read(1024 * 1024):
                size += len(chunk)
                if size > 1024 * 1024 * 1024:
                    raise ValueError("Source exceeds the 1 GiB upload limit")
                digest.update(chunk)
                handle.write(chunk)
        expected = request.headers.get("X-Source-Sha256", "").lower()
        if expected and digest.hexdigest() != expected:
            raise ValueError("Source checksum mismatch")
        previous_import = scheduled_ingestion.status()["latest"].get(kind)
        if kind != "forecast" and previous_import and previous_import["sha256"] == digest.hexdigest():
            return {"status": "ok", "dataset": kind, "rows": previous_import["total_rows"], "sha256": digest.hexdigest(), "unchanged": True}
        if kind in scheduled_ingestion.CHANNELS:
            base = scheduled_ingestion.CHANNELS[kind][1]
            for previous in (base.with_suffix(".csv"), base.with_suffix(".xlsx")):
                if previous.exists():
                    archive_source(previous, DATA_DIR / "upload-history" / "legacy")
        rows = scheduled_ingestion.ingest(path, kind)
        if kind == "forecast":
            qmo_service.invalidate_forecast_dependents()
        return {"status": "ok", "dataset": kind, "rows": rows, "sha256": digest.hexdigest()}
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc
    finally:
        path.unlink(missing_ok=True)


@router.get("/ingestion-data/{kind}")
def supplemental_records(request: Request, kind: Literal["hourly_actuals", "anomaly"], port_cd: int = Query(ge=1), date_from: str = Query(pattern=r"^\d{4}-\d{2}-\d{2}$"), date_to: str = Query(pattern=r"^\d{4}-\d{2}-\d{2}$"), offset: int = Query(default=0, ge=0, le=100000), limit: int = Query(default=100, ge=1, le=500)):
    if _current_user(request) is None:
        raise HTTPException(401, "Not authenticated")
    _assert_port_access(request, port_cd)
    from ..services import scheduled_ingestion
    return {"items": scheduled_ingestion.records(kind, port_cd, date_from, date_to, offset, limit)}


@router.post("/upload", response_model=UploadResult)
async def upload_excel(request: Request, file: UploadFile = File(...)):
    """Upload a forecasting file (.xlsx or .csv). Overwrites any previously uploaded data."""
    _require_admin(request)
    save_path = _target_upload_path(file.filename, "data.xlsx", EXCEL_PATH)
    rows = await _validated_upload_replace(
        file,
        save_path=save_path,
        expected_schema="hourly",
        loader=data_store.load_from_disk,
    )
    qmo_service.invalidate_forecast_dependents()
    ports = data_store.get_ports()
    dr = data_store.get_date_range()
    segments = list({p.segment for p in ports})
    ports_count = len(ports) if ports else data_store.count_unique_ports()

    return UploadResult(
        status="ok",
        rows_parsed=rows,
        ports_found=ports_count,
        date_range=f"{dr[0]} → {dr[1]}" if dr else "—",
        segments=segments,
        has_forecast=data_store.has_forecast_schema(),
    )


# ─── Ports ─────────────────────────────────────────────────────────────────────

@router.get("/ports", response_model=list[PortMeta])
def list_ports(request: Request):
    """List all ports present in the uploaded data."""
    return _filter_by_user_port(request, data_store.get_ports())


@router.get("/ports/summary", response_model=list[PortSummary])
def port_summaries(request: Request):
    """Aggregated summary per port (total volume, avg, max, date range)."""
    return _filter_by_user_port(request, data_store.get_port_summary())


# ─── Daily traffic ─────────────────────────────────────────────────────────────

@router.get("/traffic/daily", response_model=list[DailyTraffic])
def daily_traffic(
    request: Request,
    port_cd: int | None = Query(None, description="Filter by port code"),
    date_from: str | None = Query(None, description="YYYY-MM-DD"),
    date_to: str | None = Query(None, description="YYYY-MM-DD"),
    segment: str | None = Query(None, description="e.g. ركاب or شحن"),
    limit: int = Query(500, ge=1, le=10000),
):
    """Daily VOLUME records, optionally filtered by port, date range, and segment."""
    port_cd = _scope_port(request, port_cd)
    return data_store.get_daily_traffic(
        port_cd=port_cd,
        date_from=date_from,
        date_to=date_to,
        segment=segment,
        limit=limit,
    )


# ─── Heatmap ───────────────────────────────────────────────────────────────────

@router.get("/heatmap", response_model=list[HeatmapPoint])
def heatmap(request: Request):
    """Heatmap points derived from the latest 7 days of volume data."""
    return data_store.get_heatmap(port_cd=_scope_port(request, None))


# ─── Forecast ──────────────────────────────────────────────────────────────────

@router.get("/forecast", response_model=list[ForecastPoint])
def forecast(
    request: Request,
    port_cd: int | None = Query(None, description="Filter by port code"),
    group: int | None = Query(None, ge=1, le=4, description="1=passengers in, 2=passengers out, 3=cargo in, 4=cargo out"),
    date_from: str | None = Query(None, description="YYYY-MM-DD"),
    date_to: str | None = Query(None, description="YYYY-MM-DD"),
):
    """Daily actual + predicted per port & group.

    Predicted comes from the hourly-predictions file (daily-aggregated via FF).
    Actual comes from the separately uploaded daily-actuals file.
    """
    port_cd = _scope_port(request, port_cd)
    return data_store.get_forecast_rows(
        port_cd=port_cd, group=group, date_from=date_from, date_to=date_to
    )


@router.get("/forecast/hourly", response_model=list[HourlyForecastPoint])
def forecast_hourly(
    request: Request,
    port_cd: int = Query(..., description="Port code"),
    group: int = Query(..., ge=1, le=4, description="Group 1..4"),
    date: str = Query(..., description="YYYY-MM-DD"),
):
    """24-hour prediction breakdown for a specific (port, group, day).

    Per product spec, only hourly *predictions* are available — hourly
    actuals are intentionally not tracked.

    Each row is enriched with the shared peak-hour definition (also used by
    QMO and the shift roster) computed live from this same day's values --
    no dependency on a separate QMO volume table.
    """
    _assert_port_access(request, port_cd)
    rows = data_store.get_hourly_forecast(port_cd=port_cd, group=group, date=date)
    hourly_values = {
        r["hour"]: r["predicted"] for r in rows if r.get("predicted") is not None
    }
    peaks_by_hour = {p.hour: p for p in peak_hours.compute_hour_peaks(hourly_values, **peak_hours.configured_peak_options())}
    for r in rows:
        info = peaks_by_hour.get(r["hour"])
        if info is not None:
            r["peak_factor"] = round(info.peak_factor, 2)
            r["is_peak_hour"] = info.is_peak_hour
            r["sustained_peak"] = info.sustained_peak
    return rows


# ─── Actuals upload (separate channel) ─────────────────────────────────────────

@router.post("/upload/actuals", response_model=ActualsUploadResult)
async def upload_actuals(request: Request, file: UploadFile = File(...)):
    """Upload the daily-actuals file (columns: PORT_CODE, DATE, GROUP, Actual).

    This file is kept separate from the hourly-predictions file. The dashboard
    joins them by (port, group, date) when rendering the Actual line.
    """
    _require_admin(request)
    save_path = _target_upload_path(file.filename, "actuals.xlsx", ACTUALS_PATH)
    values_present = await _validated_upload_replace(
        file,
        save_path=save_path,
        expected_schema="actuals",
        loader=data_store.load_actuals_from_disk,
    )
    # Build summary
    from ..services.data_store import _actuals_df, _lock
    with _lock:
        df = _actuals_df.copy() if _actuals_df is not None else None
    if df is None or df.empty:
        return ActualsUploadResult(
            status="ok", rows_parsed=0, values_present=0,
            ports_found=0, date_range="—",
        )
    return ActualsUploadResult(
        status="ok",
        rows_parsed=len(df),
        values_present=values_present,
        ports_found=int(df["PORT_CD"].nunique()),
        date_range=f"{df['DATE_STR'].min()} → {df['DATE_STR'].max()}",
    )


# ─── Aligned daily-forecast upload (canonical PROD_BEST_FORECAST + CI bands) ───

@router.post("/upload/aligned", response_model=AlignedUploadResult)
async def upload_aligned(request: Request, file: UploadFile = File(...)):
    """Upload the canonical daily-aligned forecast file.

    Expected columns: DATE, PORT_CODE, GROUP, SOURCE, CFE_UPPER, CFE_LOWER,
    PROD_BEST_FORECAST. This is the **preferred** source for daily predictions
    on the chart (the hourly file is used only for the 24-hour breakdown).
    """
    _require_admin(request)
    save_path = _target_upload_path(file.filename, "aligned.xlsx", ALIGNED_PATH)
    rows = await _validated_upload_replace(
        file,
        save_path=save_path,
        expected_schema="aligned",
        loader=data_store.load_aligned_from_disk,
    )
    from ..services.data_store import _aligned_df, _lock
    with _lock:
        df = _aligned_df.copy() if _aligned_df is not None else None
    if df is None or df.empty:
        return AlignedUploadResult(
            status="ok", rows_parsed=0, ports_found=0,
            groups_found=[], date_range="—", has_ci=False,
        )
    return AlignedUploadResult(
        status="ok",
        rows_parsed=rows,
        ports_found=int(df["PORT_CD"].nunique()),
        groups_found=sorted(df["GROUP"].unique().astype(int).tolist()),
        date_range=f"{df['DATE_STR'].min()} → {df['DATE_STR'].max()}",
        has_ci=bool({"CI_LOWER", "CI_UPPER"}.issubset(df.columns)),
    )


# ─── Events upload (regional holidays / cultural / sports / business) ─────────

@router.post("/upload/events", response_model=EventsUploadResult)
async def upload_events(request: Request, file: UploadFile = File(...)):
    """Upload the regional events / holidays file.

    Expected columns: Date, Day, Country, Event_Type, Event_Behavior, Event_Name,
    Day_Number, Event_Category_New. Used to explain *why* a particular day
    spikes — e.g., "F1 Saudi GP" for a Bahrain Causeway peak on Apr 17.
    """
    _require_admin(request)
    save_path = _target_upload_path(file.filename, "events.xlsx", EVENTS_PATH)
    rows = await _validated_upload_replace(
        file,
        save_path=save_path,
        expected_schema="events",
        loader=data_store.load_events_from_disk,
    )
    from ..services.data_store import _events_df, _lock
    with _lock:
        df = _events_df.copy() if _events_df is not None else None
    if df is None or df.empty:
        return EventsUploadResult(
            status="ok", rows_parsed=0, countries_found=[], date_range="—",
        )
    return EventsUploadResult(
        status="ok",
        rows_parsed=rows,
        countries_found=sorted(df["COUNTRY"].dropna().unique().tolist()),
        date_range=f"{df['DATE_STR'].min()} → {df['DATE_STR'].max()}",
    )


# ─── QMO lanes upload (out_lanes.csv) ────────────────────────────────────────

@router.post("/upload/qmo-lanes", response_model=QmoLanesUploadResult)
async def upload_qmo_lanes(request: Request, file: UploadFile = File(...)):
    """Upload the QMO out_lanes export used by the Resource Status table."""
    _require_admin(request)
    filename = file.filename or ""
    suffix = Path(filename).suffix.lower()
    if suffix not in {".csv", ".xlsx", ".xls"}:
        raise HTTPException(status_code=400, detail="Please upload a QMO .csv, .xlsx, or .xls file.")

    data_dir = qmo_store.qmo_upload_dir()
    data_dir.mkdir(parents=True, exist_ok=True)
    fd, tmp_name = tempfile.mkstemp(
        prefix=".qmo-lanes-upload-",
        suffix=suffix,
        dir=data_dir,
    )
    tmp_path = Path(tmp_name)
    try:
        with open(fd, "wb") as f:
            shutil.copyfileobj(file.file, f)
        status = qmo_store.publish_lanes_upload(tmp_path)
        return QmoLanesUploadResult(
            status="ok",
            rows_parsed=int(status["rows"]),
            ports_found=int(status["ports_found"]),
            date_range=str(status["date_range"]),
            source_file=str(status["source_file"]),
        )
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"QMO upload rejected: {exc}") from exc
    finally:
        if tmp_path.exists():
            try:
                tmp_path.unlink()
            except OSError:
                pass


# ─── Events query — what's happening for a port on a date / range ─────────────

@router.get("/events", response_model=list[EventInfo])
def events(
    request: Request,
    port_cd: int = Query(..., description="Port code — events are filtered by relevant countries"),
    date: str | None = Query(None, description="Single day — YYYY-MM-DD"),
    date_from: str | None = Query(None, description="YYYY-MM-DD"),
    date_to: str | None = Query(None, description="YYYY-MM-DD"),
):
    """Events relevant to *port_cd*, filtered by date or range.

    The port is mapped to a set of countries (KSA + the neighbour + ME) and
    only events from those countries are returned.
    """
    _assert_port_access(request, port_cd)
    return data_store.get_events_for_port(
        port_cd=port_cd, date=date, date_from=date_from, date_to=date_to
    )


@router.get("/events/export")
def export_events(
    request: Request,
    port_cd: int = Query(..., description="Port code"),
    report_format: Literal["xlsx", "pdf"] = Query(..., alias="format"),
    lang: Literal["ar", "en"] = Query("ar"),
    date: str | None = Query(None, pattern=r"^\d{4}-\d{2}-\d{2}$"),
    date_from: str | None = Query(None, pattern=r"^\d{4}-\d{2}-\d{2}$"),
    date_to: str | None = Query(None, pattern=r"^\d{4}-\d{2}-\d{2}$"),
):
    """Download the same port-scoped event window shown in the dashboard."""
    _assert_port_access(request, port_cd)
    if not date and not date_from:
        raise HTTPException(status_code=400, detail="Provide date or date_from")
    if date_from and date_to and date_from > date_to:
        raise HTTPException(status_code=400, detail="date_from must be before date_to")

    rows = data_store.get_events_for_port(
        port_cd=port_cd,
        date=date,
        date_from=date_from,
        date_to=date_to,
    )
    port = next((item for item in data_store.get_ports() if item.port_cd == port_cd), None)
    port_name = port.port_name if port and port.port_name else str(port_cd)
    period_label = date or (date_from if date_from == date_to else f"{date_from or ''} - {date_to or ''}")
    common = {
        "events": rows,
        "port_name": port_name,
        "period_label": period_label,
        "lang": lang,
    }
    if report_format == "xlsx":
        content = event_reports.build_events_xlsx(**common)
        media_type = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    else:
        content = event_reports.build_events_pdf(**common)
        media_type = "application/pdf"

    range_key = date or f"{date_from or 'start'}-{date_to or 'end'}"
    filename = f"rased-events-port-{port_cd}-{range_key}.{report_format}"
    _record_activity_safely(
        request,
        "export_initiated",
        page="events",
        metadata={"format": report_format, "rows": len(rows), "port_cd": port_cd},
    )
    return StreamingResponse(
        iter([content]),
        media_type=media_type,
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"',
            "X-Report-Filename": filename,
            "Cache-Control": "no-store",
        },
    )


@router.post("/upload/qmo-resources")
def upload_qmo_resources(
    request: Request,
    real_port: UploadFile | None = File(None),
    real_employee: UploadFile | None = File(None),
):
    """Replace baseline inputs across all ports, committing both files together."""
    _require_qmo_admin(request)
    from ..services.qmo.resource_upload import replace_resources

    contents = []
    for file in (real_port, real_employee):
        if file is None:
            contents.append(None)
            continue
        if not (file.filename or "").lower().endswith(".csv"):
            raise HTTPException(status_code=400, detail="Resource uploads must be .csv files")
        content = file.file.read(10 * 1024 * 1024 + 1)
        if len(content) > 10 * 1024 * 1024:
            raise HTTPException(status_code=413, detail="Each resource file must be 10 MB or smaller")
        contents.append(content)
    try:
        return replace_resources(*contents)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.get("/qmo/resources")
def qmo_resources(
    request: Request,
    port_cd: int | None = Query(None, description="Port code"),
    port_name: str | None = Query(None, description="QMO port name"),
    date: str | None = Query(None, description="YYYY-MM-DD"),
    scenario_id: int | None = Query(None, description="QMO scenario id"),
):
    """Return calculated QMO resources in the dashboard-facing shape."""
    resolved_cd, resolved_name = _qmo_port_for_request(
        request,
        port_cd=port_cd,
        port_name=port_name,
    )
    if scenario_id is not None:
        _assert_qmo_scenario_access(request, scenario_id)
    resources = qmo_service.get_dashboard_resources(
        port_cd=resolved_cd,
        port_name=resolved_name,
        date=date,
        scenario_id=scenario_id,
    )
    if resources is None:
        raise HTTPException(status_code=404, detail="No calculated QMO resources found")
    return resources


@router.get("/qmo/scenarios")
def qmo_scenarios(request: Request):
    """List QMO baseline and editable scenarios."""
    user = _require_qmo_user(request)
    return qmo_service.list_scenarios(None if auth_store.is_admin(user) else user.id)


@router.post("/qmo/scenarios")
def qmo_create_scenario(request: Request):
    """Create an editable QMO scenario copied from the baseline."""
    user = _require_qmo_user(request)
    if auth_store.is_admin(user):
        raise HTTPException(status_code=403, detail="Administrators manage the baseline; port scenarios belong to scoped users")
    port_cd, port_name = _qmo_port_for_request(request)
    try:
        return qmo_service.create_scenario(
            owner_user_id=user.id,
            port_cd=int(port_cd),
            port_name=str(port_name),
        )
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from e


@router.get("/qmo/scenarios/{scenario_id}/port-config")
def qmo_port_config(
    request: Request,
    scenario_id: int,
    port_name: str | None = Query(None, description="Optional QMO port name"),
):
    """List editable QMO port capacity and stage configuration rows."""
    scenario = _assert_qmo_scenario_access(request, scenario_id)
    if not auth_store.is_admin(_current_user(request)):
        _, port_name = _qmo_port_for_request(request, port_cd=scenario.get("port_cd"), port_name=port_name)
    try:
        return qmo_service.list_port_config(scenario_id, port_name=port_name)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from e


@router.patch("/qmo/scenarios/{scenario_id}/port-config/{config_id}")
def qmo_update_port_config(
    request: Request,
    scenario_id: int,
    config_id: int,
    payload: dict = Body(...),
):
    """Update one QMO port configuration row. PortConfig has no
    what-if-editable form (baseline_only=True, unchanged), and baseline
    itself is now read-only too (see service.update_port_config) -- so
    this endpoint always rejects; upload a file to change it."""
    _require_qmo_admin(request)
    _assert_qmo_scenario_access(request, scenario_id, baseline_only=True)
    try:
        return qmo_service.update_port_config(scenario_id, config_id, payload)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from e


@router.get("/qmo/scenarios/{scenario_id}/employees")
def qmo_employees(
    request: Request,
    scenario_id: int,
    port_name: str | None = Query(None, description="Optional QMO port name"),
):
    """List editable QMO employee shift rows."""
    scenario = _assert_qmo_scenario_access(request, scenario_id)
    if not auth_store.is_admin(_current_user(request)):
        _, port_name = _qmo_port_for_request(request, port_cd=scenario.get("port_cd"), port_name=port_name)
    try:
        return qmo_service.list_employees(scenario_id, port_name=port_name)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from e


@router.patch("/qmo/scenarios/{scenario_id}/employees/{employee_id}")
def qmo_update_employee(
    request: Request,
    scenario_id: int,
    employee_id: int,
    payload: dict = Body(...),
):
    """Update one QMO employee row on a what-if scenario and clear stale
    calculated results. Admins manage staffing via file upload, not direct
    edits (baseline is read-only, and admins have no owned what-if scenario
    to edit either -- see service.update_employee); this is unchanged for
    non-admins editing their own what-if scenario."""
    scenario = _assert_qmo_scenario_access(request, scenario_id)
    if auth_store.is_admin(_current_user(request)):
        raise HTTPException(
            status_code=403,
            detail="Administrators manage baseline staffing through the roster employee editor or CSV upload",
        )
    _, allowed_port_name = _qmo_port_for_request(request, port_cd=scenario.get("port_cd"))
    try:
        return qmo_service.update_employee(
            scenario_id,
            employee_id,
            payload,
            allowed_port_name=allowed_port_name,
        )
    except PermissionError as e:
        raise HTTPException(status_code=403, detail=str(e)) from e
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from e


@router.patch("/qmo/baseline-employees/{employee_id}")
def qmo_update_baseline_employee(request: Request, employee_id: int, payload: dict = Body(...)):
    """Admin update of baseline staffing; same validation as the employee CSV."""
    _require_qmo_admin(request)
    from ..services.qmo.resource_upload import update_baseline_employee
    try:
        return update_baseline_employee(employee_id, payload)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.post("/qmo/roster/import")
async def qmo_import_roster_csv(
    request: Request, port_name: str = Query(...), preview: bool = Query(True), file: UploadFile = File(...),
):
    _require_qmo_admin(request)
    if not (file.filename or "").lower().endswith(".csv"):
        raise HTTPException(status_code=400, detail="Select a CSV file")
    content = await file.read(10 * 1024 * 1024 + 1)
    if len(content) > 10 * 1024 * 1024:
        raise HTTPException(status_code=413, detail="CSV must be 10 MB or smaller")
    from ..services.qmo.roster_upload import import_roster_csv
    try:
        return import_roster_csv(content, port_name, preview=preview)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.get("/qmo/roster-rules")
def qmo_roster_rules(
    request: Request,
    port_name: str | None = Query(None, description="Optional QMO port name"),
):
    """List editable QMO shift-roster staffing rules.

    Port-scoped only -- not tied to a QMO scenario/baseline, since a shift
    roster describes real operational staffing, not a what-if staffing
    variant the way Employee/PortConfig rows are.
    """
    if not auth_store.is_admin(_current_user(request)):
        _, port_name = _qmo_port_for_request(request, port_name=port_name)
    else:
        _require_qmo_user(request)
    try:
        return qmo_service.list_roster_rules(port_name=port_name)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from e


@router.get("/qmo/port-employee-roles")
def qmo_port_employee_roles(
    request: Request,
    port_name: str = Query(..., description="QMO port name"),
):
    """The port's configured employee roles (from PortConfig), used to
    populate a roster rule's job_family dropdown -- job_family must match
    one of these (see qmo_service._validate_job_family)."""
    if not auth_store.is_admin(_current_user(request)):
        _, port_name = _qmo_port_for_request(request, port_name=port_name)
    else:
        _require_qmo_user(request)
    return qmo_service.list_employee_roles_for_port(port_name)


@router.post("/qmo/roster-rules")
def qmo_create_roster_rule(
    request: Request,
    payload: dict = Body(...),
):
    """Create one QMO shift-roster staffing rule row."""
    _require_qmo_admin(request)
    try:
        if payload.get("roster_only") is True:
            return qmo_service.create_roster_only_employee(payload)
        return qmo_service.create_roster_rule(payload)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from e


@router.patch("/qmo/roster-rules/{rule_id}")
def qmo_update_roster_rule(
    request: Request,
    rule_id: int,
    payload: dict = Body(...),
):
    """Update one QMO shift-roster staffing rule row and clear its stale generated assignments."""
    _require_qmo_admin(request)
    try:
        return qmo_service.update_roster_rule(rule_id, payload)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from e


@router.delete("/qmo/roster-rules/{rule_id}")
def qmo_delete_roster_rule(
    request: Request,
    rule_id: int,
):
    """Delete one QMO shift-roster staffing rule row."""
    _require_qmo_admin(request)
    try:
        return qmo_service.delete_roster_rule(rule_id)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from e


@router.get("/qmo/roster-rules/{rule_id}/surplus-suggestion")
def qmo_roster_rule_surplus_suggestion(
    request: Request,
    rule_id: int,
):
    """Advisory suggestion for a roster rule's surplus_count, derived from
    real traffic volume and the peak shift's configured productivity.
    Never applied automatically -- surplus_count stays manual."""
    _require_qmo_user(request)
    try:
        result = qmo_service.get_roster_rule_surplus_suggestion(rule_id)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from e
    if not auth_store.is_admin(_current_user(request)):
        _qmo_port_for_request(request, port_name=result["portName"])
    return result


@router.get("/qmo/roster-port-settings")
def qmo_roster_port_settings(
    request: Request,
    port_name: str = Query(..., description="QMO port name"),
):
    """Get the work/rest rotation length configured for a specific port."""
    if not auth_store.is_admin(_current_user(request)):
        _, port_name = _qmo_port_for_request(request, port_name=port_name)
    else:
        _require_qmo_user(request)
    try:
        return qmo_service.get_roster_port_settings(port_name)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from e


@router.patch("/qmo/roster-port-settings")
def qmo_update_roster_port_settings(
    request: Request,
    port_name: str = Query(..., description="QMO port name"),
    payload: dict = Body(...),
):
    """Set the work/rest rotation length (e.g. 12 work / 6 rest days) for a specific port."""
    _require_qmo_admin(request)
    try:
        return qmo_service.update_roster_port_settings(port_name, payload)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from e


@router.post("/qmo/roster/generate")
def qmo_generate_roster(
    request: Request,
    port_name: str = Query(..., description="QMO port name"),
    month: str = Query(..., description="Month to generate, formatted YYYY-MM"),
    version: Literal["legacy", "overlap_v2"] = Query("legacy"),
    overrides: dict[str, dict[str, int]] | None = Body(
        None, description="Optional one-time per-rule shift overrides -- never persisted"
    ),
):
    """Auto-generate the monthly employee shift roster for one port.

    `overrides`, if given, is {rule_id: {"shift_1_min": .., "shift_2_min":
    .., "shift_3_min": ..}} -- applied only to build this one grid, never
    written back to Employee or QMORosterRule (see service.generate_roster)."""
    user = _require_qmo_user(request)
    if not auth_store.is_admin(user):
        _, port_name = _qmo_port_for_request(request, port_name=port_name)
    try:
        parsed_overrides = {int(k): v for k, v in (overrides or {}).items()}
    except (TypeError, ValueError) as e:
        raise HTTPException(status_code=400, detail="overrides keys must be rule ids") from e
    try:
        return qmo_service.generate_roster(port_name, month, overrides=parsed_overrides, version=version)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from e


@router.get("/qmo/roster")
def qmo_roster_grid(
    request: Request,
    port_name: str = Query(..., description="QMO port name"),
    month: str = Query(..., description="Month to fetch, formatted YYYY-MM"),
):
    """Fetch the generated monthly shift roster grid for one port."""
    if not auth_store.is_admin(_current_user(request)):
        _, port_name = _qmo_port_for_request(request, port_name=port_name)
    else:
        _require_qmo_user(request)
    try:
        return qmo_service.get_roster_grid(port_name, month)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from e


@router.get("/qmo/roster/export")
def qmo_roster_export(
    request: Request,
    port_name: str = Query(..., description="QMO port name"),
    month: str = Query(..., description="Month to export, formatted YYYY-MM"),
    lang: Literal["ar", "en"] = Query("ar"),
):
    """Download the generated monthly shift roster as a formatted .xlsx file."""
    if not auth_store.is_admin(_current_user(request)):
        _, port_name = _qmo_port_for_request(request, port_name=port_name)
    else:
        _require_qmo_user(request)
    try:
        grid = qmo_service.get_roster_grid(port_name, month)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from e

    content = roster_export.build_roster_xlsx(grid=grid, port_name=port_name, month=month, lang=lang)
    filename = f"rased-roster-{port_name.replace(' ', '-')}-{month}.xlsx"
    _record_activity_safely(
        request, "export_initiated",
        page="qmo-roster", metadata={"format": "xlsx", "port_name": port_name, "month": month},
    )
    return StreamingResponse(
        iter([content]),
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"',
            "X-Report-Filename": filename,
            "Cache-Control": "no-store",
        },
    )


@router.post("/qmo/scenarios/{scenario_id}/calculate")
def qmo_calculate(
    request: Request,
    scenario_id: int,
    port_cd: int | None = Query(None, description="Optional Rased port code"),
    port_name: str | None = Query(None, description="Optional QMO port name"),
    date: str | None = Query(None, description="Optional ISO date to calculate"),
):
    """Run the QMO calculation for a scenario, optionally scoped to one port."""
    scenario = _assert_qmo_scenario_access(request, scenario_id)
    try:
        if auth_store.is_admin(_current_user(request)):
            if not scenario["is_baseline"]:
                raise HTTPException(status_code=403, detail="Administrators calculate the baseline only")
            _, resolved_port = _qmo_port_for_request(
                request,
                port_cd=port_cd,
                port_name=port_name,
                required=False,
            )
        else:
            _, resolved_port = _qmo_port_for_request(
                request,
                port_cd=scenario.get("port_cd"),
                port_name=port_name,
            )
        return qmo_service.calculate(scenario_id, port_name=resolved_port, date=date)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from e


@router.get("/qmo/scenarios/{scenario_id}/results/{port_name}/lanes")
def qmo_lanes(
    request: Request,
    scenario_id: int,
    port_name: str,
    date: str | None = Query(None),
    hour: int | None = Query(None),
    stage: str | None = Query(None),
    status: str | None = Query(None),
    limit: int = Query(1000, ge=1, le=10000),
):
    scenario = _assert_qmo_scenario_access(request, scenario_id)
    _qmo_port_for_request(request, port_cd=scenario.get("port_cd"), port_name=port_name)
    return qmo_service.get_lanes(
        scenario_id=scenario_id,
        port_name=port_name,
        date=date,
        hour=hour,
        stage=stage,
        status=status,
        limit=limit,
    )


@router.get("/qmo/scenarios/{scenario_id}/forecast-dates/{port_name}")
def qmo_forecast_dates(
    request: Request,
    scenario_id: int,
    port_name: str,
):
    scenario = _assert_qmo_scenario_access(request, scenario_id)
    _qmo_port_for_request(request, port_cd=scenario.get("port_cd"), port_name=port_name)
    return qmo_service.get_forecast_dates(port_name)


@router.get("/qmo/scenarios/{scenario_id}/results/{port_name}/daily")
def qmo_daily(
    request: Request,
    scenario_id: int,
    port_name: str,
    date: str | None = Query(None),
):
    scenario = _assert_qmo_scenario_access(request, scenario_id)
    _qmo_port_for_request(request, port_cd=scenario.get("port_cd"), port_name=port_name)
    return qmo_service.get_daily_metrics(
        scenario_id=scenario_id,
        port_name=port_name,
        date=date,
    )


@router.get("/qmo/scenarios/{scenario_id}/results/{port_name}/shifts")
def qmo_shifts(
    request: Request,
    scenario_id: int,
    port_name: str,
    date: str | None = Query(None),
):
    scenario = _assert_qmo_scenario_access(request, scenario_id)
    _qmo_port_for_request(request, port_cd=scenario.get("port_cd"), port_name=port_name)
    return qmo_service.get_shift_summaries(scenario_id=scenario_id, port_name=port_name, date=date)


# QMO resource-board intelligence.

@router.get("/qmo/resource-board", response_model=QmoResourceBoardResponse)
def qmo_resource_board(
    request: Request,
    port_cd: int = Query(..., description="Port code"),
    date: str = Query(..., pattern=r"^\d{4}-\d{2}-\d{2}$", description="YYYY-MM-DD"),
):
    """QMO resource-board intelligence for a single port and date."""
    _assert_port_access(request, port_cd)
    return qmo_store.get_resource_board(port_cd=port_cd, date=date)


@router.get("/qmo/resource-table", response_model=QmoResourceTableResponse)
def qmo_resource_table(
    request: Request,
    port_cd: int = Query(..., description="Port code"),
    date: str = Query(..., pattern=r"^\d{4}-\d{2}-\d{2}$", description="YYYY-MM-DD"),
):
    """QMO resource-status table for a single port/date, based on out_lanes.csv."""
    _assert_port_access(request, port_cd)
    return qmo_store.get_resource_table(port_cd=port_cd, date=date)


@router.get("/qmo/manual-resources", response_model=QmoManualResourcesListResponse)
def qmo_manual_resources(
    request: Request,
    port_cd: int = Query(..., description="Port code"),
    date: str = Query(..., pattern=r"^\d{4}-\d{2}-\d{2}$", description="YYYY-MM-DD"),
):
    """Manual QMO resource overrides for Al-Khafji only."""
    _assert_manual_qmo_resources_enabled()
    _assert_port_access(request, port_cd)
    if int(port_cd) != qmo_store.KHAFJI_PORT_CD:
        raise HTTPException(status_code=404, detail="Manual resource entry is only available for Al-Khafji")
    return qmo_store.get_manual_resource_overrides(port_cd=port_cd, date=date)


@router.post("/qmo/manual-resources", response_model=QmoManualResourcesResponse)
def qmo_save_manual_resources(payload: QmoManualResourcesRequest, request: Request):
    """Save a selected-shift manual resource override for Al-Khafji only."""
    _assert_manual_qmo_resources_enabled()
    _assert_port_access(request, payload.port_cd)
    if int(payload.port_cd) != qmo_store.KHAFJI_PORT_CD:
        raise HTTPException(status_code=403, detail="Manual resource entry is only available for Al-Khafji")
    try:
        result = qmo_store.save_manual_resource_override(
            port_cd=payload.port_cd,
            date=payload.date,
            shift_id=payload.shift_id,
            resources=payload.resources.model_dump() if payload.resources is not None else None,
            rows=[item.model_dump() for item in payload.rows],
            notes=payload.notes,
        ) | {"resourceTable": qmo_store.get_resource_table(port_cd=payload.port_cd, date=payload.date)}
        _record_activity_safely(
            request,
            "manual_resource_added",
            page_path="/rased",
            module="qmo",
            status="success",
            port_cd=payload.port_cd,
            metadata={
                "date": payload.date,
                "shift_id": payload.shift_id,
                "rows_count": len(payload.rows),
                "has_notes": bool(payload.notes),
            },
        )
        return result
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.post("/qmo/assistant", response_model=QmoAssistantResponse)
def qmo_resource_assistant(payload: QmoAssistantRequest, request: Request):
    """Read-only, selected-port-scoped QMO resource assistant."""
    _assert_port_access(request, payload.selected_port_code)
    return qmo_assistant.answer_question(
        selected_port_code=payload.selected_port_code,
        date=payload.date,
        message=payload.message,
        language=payload.language,
        history=[item.model_dump() for item in payload.history],
    )


# ─── Debug / diagnostic endpoints ─────────────────────────────────────────────

@router.get("/debug/data-quality")
def data_quality(request: Request):
    """Comprehensive integration audit.

    Surfaces what's loaded, the date ranges per source, port coverage, and any
    join gaps. Use this to verify that predictions, actuals, and the aligned
    canonical file line up the way you expect before sharing the dashboard.

    Suggested CLI:
        curl http://localhost:3001/api/debug/data-quality | jq
    """
    _require_admin(request)
    from ..services.data_store import _df, _aligned_df, _actuals_df, _events_df, _lock
    import pandas as pd

    def _summarize(df, label, has_ci=False):
        if df is None or len(df) == 0:
            return {"loaded": False, "label": label}
        out = {
            "loaded": True,
            "label": label,
            "rows": int(len(df)),
            "ports": sorted(df["PORT_CD"].dropna().astype(int).unique().tolist()) if "PORT_CD" in df.columns else [],
            "groups": sorted(df["GROUP"].dropna().astype(int).unique().tolist()) if "GROUP" in df.columns else [],
            "date_min": str(df["DATE_STR"].min()) if "DATE_STR" in df.columns else None,
            "date_max": str(df["DATE_STR"].max()) if "DATE_STR" in df.columns else None,
            "unique_dates": int(df["DATE_STR"].nunique()) if "DATE_STR" in df.columns else 0,
        }
        if has_ci:
            out["has_ci"] = bool({"CI_LOWER", "CI_UPPER"}.issubset(df.columns))
        return out

    with _lock:
        pred_df = _df.copy() if _df is not None else None
        align_df = _aligned_df.copy() if _aligned_df is not None else None
        act_df = _actuals_df.copy() if _actuals_df is not None else None
        ev_df = _events_df.copy() if _events_df is not None else None

    pred_summary = _summarize(pred_df, "predictions (hourly)")
    align_summary = _summarize(align_df, "aligned (canonical daily)", has_ci=True)
    act_summary = _summarize(act_df, "actuals (daily)")
    events_summary = {"loaded": False, "label": "events / holidays"}
    if ev_df is not None and len(ev_df) > 0:
        events_summary = {
            "loaded": True,
            "label": "events / holidays",
            "rows": int(len(ev_df)),
            "countries": sorted(ev_df["COUNTRY"].dropna().unique().tolist()),
            "date_min": str(ev_df["DATE_STR"].min()),
            "date_max": str(ev_df["DATE_STR"].max()),
            "by_type": ev_df["EVENT_TYPE"].value_counts().to_dict() if "EVENT_TYPE" in ev_df.columns else {},
        }

    if pred_summary.get("loaded") and pred_df is not None and "HOUR" in pred_df.columns:
        pred_summary["schema"] = "hourly"
        pred_summary["hours_per_day"] = int(pred_df["HOUR"].nunique())
    else:
        pred_summary["schema"] = "daily"

    if act_summary.get("loaded") and act_df is not None:
        act_summary["values_present"] = int(act_df["ACTUAL"].notna().sum())
        act_summary["values_missing"] = int(act_df["ACTUAL"].isna().sum())

    # Cross-source coverage
    pred_ports = set(pred_summary.get("ports", []))
    align_ports = set(align_summary.get("ports", []))
    act_ports = set(act_summary.get("ports", []))
    all_ports = pred_ports | align_ports | act_ports

    pred_dates = set(pred_df["DATE_STR"].dropna().unique().tolist()) if pred_df is not None and "DATE_STR" in pred_df.columns else set()
    align_dates = set(align_df["DATE_STR"].dropna().unique().tolist()) if align_df is not None and "DATE_STR" in align_df.columns else set()
    act_dates = set(act_df["DATE_STR"].dropna().unique().tolist()) if act_df is not None and "DATE_STR" in act_df.columns else set()

    # Compute join gaps:
    # 1. Aligned dates not in actuals (future predictions, expected)
    # 2. Actuals dates not in aligned (history, expected — but flag if pred file is supposed to cover them)
    # 3. Ports in aligned but not in actuals (or vice versa)
    coverage = {
        "all_ports": sorted(all_ports),
        "ports_in_predictions_only": sorted(pred_ports - align_ports - act_ports),
        "ports_in_aligned_only": sorted(align_ports - pred_ports - act_ports),
        "ports_in_actuals_only": sorted(act_ports - pred_ports - align_ports),
        "ports_in_all_three": sorted(pred_ports & align_ports & act_ports),
        "aligned_only_dates": sorted(align_dates - act_dates),
        "actuals_only_dates": sorted(act_dates - align_dates),
        "overlap_dates": sorted(align_dates & act_dates),
    }

    # Per-port × per-group value counts (helps spot a missing series).
    by_port_group: list[dict] = []
    if act_df is not None and not act_df.empty:
        grouped = act_df.groupby(["PORT_CD", "GROUP"])
        for (pc, g), grp in grouped:
            present = int(grp["ACTUAL"].notna().sum())
            total = int(len(grp))
            by_port_group.append({
                "port_cd": int(pc),
                "group": int(g),
                "actual_values_present": present,
                "actual_total_rows": total,
                "actual_coverage_pct": round(present / max(1, total) * 100, 1),
                "first_actual_date": str(grp.dropna(subset=["ACTUAL"])["DATE_STR"].min()) if present > 0 else None,
                "last_actual_date": str(grp.dropna(subset=["ACTUAL"])["DATE_STR"].max()) if present > 0 else None,
            })

    # Cross-file consistency: aligned PROD_BEST_FORECAST should equal hourly FF
    # for the same (port, group, date). The hourly schema's FF is the daily
    # total, so the two MUST agree if both files came from the same model run.
    consistency: dict = {"checked": 0, "matched": 0, "mismatches": []}
    if pred_df is not None and align_df is not None and "HOUR" in pred_df.columns and {"PORT_CD", "GROUP", "PREDICTED", "DATE_STR"}.issubset(pred_df.columns) and {"PORT_CD", "GROUP", "PREDICTED", "DATE_STR"}.issubset(align_df.columns):
        # Daily FF from hourly file (constant per day per port per group)
        ff = pred_df.drop_duplicates(subset=["PORT_CD", "GROUP", "DATE_STR"], keep="first")[["PORT_CD", "GROUP", "DATE_STR", "PREDICTED"]].rename(columns={"PREDICTED": "FF"})
        pb = align_df[["PORT_CD", "GROUP", "DATE_STR", "PREDICTED"]].rename(columns={"PREDICTED": "PROD_BEST_FORECAST"})
        merged = ff.merge(pb, on=["PORT_CD", "GROUP", "DATE_STR"], how="inner")
        consistency["checked"] = int(len(merged))
        # Allow ±1 unit slack (FF is INT, PROD_BEST_FORECAST is INT — both rounded)
        diff = (merged["FF"].astype(float) - merged["PROD_BEST_FORECAST"].astype(float)).abs()
        consistency["matched"] = int((diff <= 1).sum())
        bad = merged[diff > 1].head(20)
        consistency["mismatches"] = [
            {
                "port_cd": int(r["PORT_CD"]),
                "group": int(r["GROUP"]),
                "date": str(r["DATE_STR"]),
                "ff": float(r["FF"]),
                "prod_best_forecast": float(r["PROD_BEST_FORECAST"]),
                "delta": float(r["FF"] - r["PROD_BEST_FORECAST"]),
            }
            for _, r in bad.iterrows()
        ]

    return {
        "sources": {
            "predictions": pred_summary,
            "aligned": align_summary,
            "actuals": act_summary,
            "events": events_summary,
        },
        "coverage": coverage,
        "actuals_per_port_group": by_port_group,
        "consistency_check": consistency,
        "diagnostics": {
            "missing_aligned_for_actual_dates": sorted(act_dates - align_dates - pred_dates),
            "future_predictions_without_actuals": sorted(align_dates - act_dates),
        },
    }


@router.get("/debug/dump")
def debug_dump(
    request: Request,
    source: str = Query("all", description="One of: all, predictions, aligned, actuals"),
    port_cd: int | None = Query(None, description="Filter by port"),
    limit: int = Query(500, ge=1, le=10000),
):
    """Raw data dump for offline inspection.

    Returns up to *limit* rows per source as JSON. Useful for verifying that
    the parser produced the columns and types you expect.

    Suggested CLI (Windows cmd uses double quotes):
        curl "http://localhost:3001/api/debug/dump?source=actuals&port_cd=31"
    """
    _require_admin(request)
    import json as _json
    from ..services.data_store import _df, _aligned_df, _actuals_df, _lock
    with _lock:
        pred_df = _df.copy() if _df is not None else None
        align_df = _aligned_df.copy() if _aligned_df is not None else None
        act_df = _actuals_df.copy() if _actuals_df is not None else None

    def _slice(df, name):
        if df is None: return {"loaded": False, "name": name, "rows": []}
        if port_cd is not None and "PORT_CD" in df.columns:
            df = df[df["PORT_CD"] == port_cd]
        # Roundtrip via pandas' JSON serializer to coerce NaN → null and
        # Timestamp → ISO string. Plain dict serialization fails because the
        # default JSON encoder can't handle float('nan').
        rows_json = df.head(limit).to_json(orient="records", date_format="iso", default_handler=str)
        rows = _json.loads(rows_json)
        return {
            "loaded": True,
            "name": name,
            "row_count": int(len(df)),
            "columns": list(df.columns),
            "rows": rows,
        }

    out: dict = {}
    if source in ("all", "predictions"):
        out["predictions"] = _slice(pred_df, "predictions")
    if source in ("all", "aligned"):
        out["aligned"] = _slice(align_df, "aligned")
    if source in ("all", "actuals"):
        out["actuals"] = _slice(act_df, "actuals")
    return out


@router.get("/debug/integration-trace")
def integration_trace(
    request: Request,
    port_cd: int = Query(..., description="Port to trace"),
    group: int = Query(..., ge=1, le=4, description="Group 1..4"),
):
    """Trace the full join chain for one (port, group): every date with any
    value across the three sources. Best way to confirm the dashboard is
    reading the right numbers.

    Suggested CLI:
        curl 'http://localhost:3001/api/debug/integration-trace?port_cd=31&group=1' | jq
    """
    _require_admin(request)
    rows = data_store.get_forecast_rows(port_cd=port_cd, group=group)
    pred_count = sum(1 for r in rows if r.get("predicted") is not None)
    act_count = sum(1 for r in rows if r.get("actual") is not None)
    both_count = sum(
        1 for r in rows
        if r.get("predicted") is not None and r.get("actual") is not None
    )
    return {
        "port_cd": port_cd,
        "group": group,
        "row_count": len(rows),
        "with_predicted": pred_count,
        "with_actual": act_count,
        "with_both": both_count,
        "rows": rows,
    }
