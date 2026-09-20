"""
Rased Backend — FastAPI entry point.

Run with:
    uvicorn app.main:app --reload --port 8000
"""
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from .api.router import router
from .config import ACTUALS_PATH, ALIGNED_PATH, CORS_ORIGINS, EVENTS_PATH, EXCEL_PATH
from .services import activity_store, auth_store, data_store
from .services.qmo.service import init_qmo


@asynccontextmanager
async def lifespan(app: FastAPI):
    try:
        auth_store.init_auth_store()
        print("[rased] Auth store ready")
    except Exception as e:
        print(f"[rased] Could not initialize auth store: {e}")
        raise
    try:
        activity_store.init_activity_store()
        print("[rased] Activity monitoring store ready")
    except Exception as e:
        print(f"[rased] Could not initialize activity monitoring store: {e}")
        raise

    init_qmo()
    print("[rased] Unified operational database ready")
    db_datasets = data_store.initialize_from_database()

    # Legacy file fallback; loading imports it into the unified database.
    pred_candidates = [EXCEL_PATH, EXCEL_PATH.with_suffix(".csv")]
    pred_existing = [p for p in pred_candidates if p.exists()]
    pred_path = max(pred_existing, key=lambda p: p.stat().st_mtime) if pred_existing else None
    if "forecast" in db_datasets:
        print(f"[rased] Loaded {db_datasets['forecast']} prediction rows from database")
    elif pred_path:
        try:
            n = data_store.load_from_disk(pred_path)
            print(f"[rased] Loaded {n} prediction rows from {pred_path}")
        except Exception as e:
            print(f"[rased] Could not auto-load predictions: {e}")
    else:
        print("[rased] No predictions file — upload via POST /api/upload")

    # Load the most recent actuals file (.xlsx or .csv).
    act_candidates = [ACTUALS_PATH, ACTUALS_PATH.with_suffix(".csv")]
    act_existing = [p for p in act_candidates if p.exists()]
    act_path = max(act_existing, key=lambda p: p.stat().st_mtime) if act_existing else None
    if "actuals" in db_datasets:
        print(f"[rased] Loaded {db_datasets['actuals']} actual rows from database")
    elif act_path:
        try:
            n = data_store.load_actuals_from_disk(act_path)
            print(f"[rased] Loaded {n} actual values from {act_path}")
        except Exception as e:
            print(f"[rased] Could not auto-load actuals: {e}")
    else:
        print("[rased] No actuals file — upload via POST /api/upload/actuals")

    # Load the most recent aligned-forecast file.
    al_candidates = [ALIGNED_PATH, ALIGNED_PATH.with_suffix(".csv")]
    al_existing = [p for p in al_candidates if p.exists()]
    al_path = max(al_existing, key=lambda p: p.stat().st_mtime) if al_existing else None
    if "aligned" in db_datasets:
        print(f"[rased] Loaded {db_datasets['aligned']} aligned rows from database")
    elif al_path:
        try:
            n = data_store.load_aligned_from_disk(al_path)
            print(f"[rased] Loaded {n} aligned-forecast rows from {al_path}")
        except Exception as e:
            print(f"[rased] Could not auto-load aligned forecast: {e}")
    else:
        print("[rased] No aligned-forecast file — upload via POST /api/upload/aligned")

    # Load the most recent events file.
    ev_candidates = [EVENTS_PATH, EVENTS_PATH.with_suffix(".csv")]
    ev_existing = [p for p in ev_candidates if p.exists()]
    ev_path = max(ev_existing, key=lambda p: p.stat().st_mtime) if ev_existing else None
    if "events" in db_datasets:
        print(f"[rased] Loaded {db_datasets['events']} event rows from database")
    elif ev_path:
        try:
            n = data_store.load_events_from_disk(ev_path)
            print(f"[rased] Loaded {n} events from {ev_path}")
        except Exception as e:
            print(f"[rased] Could not auto-load events: {e}")
    else:
        print("[rased] No events file — upload via POST /api/upload/events")

    yield


app = FastAPI(
    title="Rased API",
    description="Saudi border-port traffic intelligence backend.",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# Verbose request logging — prints query params, response code, duration.
# Toggle via env var RASED_VERBOSE=1 (already on by default for transparency).
import os
import time
from fastapi import Request
from fastapi.responses import JSONResponse

_VERBOSE = os.getenv("RASED_VERBOSE", "1") == "1"

_PUBLIC_API_PATHS = {
    "/api/health",
    "/api/data-status",
    "/api/auth/login",
}


@app.middleware("http")
async def auth_guard(request: Request, call_next):
    """Protect Rased API endpoints with the Baseer-style bearer token flow."""
    path = request.url.path.rstrip("/") or "/"
    if (
        request.method != "OPTIONS"
        and path.startswith("/api/")
        and path not in _PUBLIC_API_PATHS
    ):
        auth_header = request.headers.get("Authorization", "")
        if not auth_header.startswith("Bearer "):
            return JSONResponse(
                status_code=401,
                content={"detail": "Missing or invalid Authorization header"},
            )
        try:
            request.state.current_user = auth_store.verify_token(auth_header[7:].strip())
        except auth_store.AuthError as exc:
            return JSONResponse(status_code=401, content={"detail": str(exc)})
    return await call_next(request)


@app.middleware("http")
async def request_logger(request: Request, call_next):
    if not _VERBOSE:
        return await call_next(request)
    start = time.perf_counter()
    qs = str(request.url.query) if request.url.query else ""
    response = await call_next(request)
    dur_ms = (time.perf_counter() - start) * 1000
    print(
        f"[req] {request.method} {request.url.path}"
        f"{('?' + qs) if qs else ''} -> {response.status_code} ({dur_ms:.1f} ms)",
        flush=True,
    )
    return response


app.include_router(router)
