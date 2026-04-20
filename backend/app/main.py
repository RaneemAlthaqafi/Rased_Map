"""
Rased Backend — FastAPI entry point.

Run with:
    uvicorn app.main:app --reload --port 8000
"""
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from .api.router import router
from .config import CORS_ORIGINS, EXCEL_PATH
from .services import data_store


@asynccontextmanager
async def lifespan(app: FastAPI):
    # On startup: load previously uploaded data if it exists.
    if EXCEL_PATH.exists():
        try:
            n = data_store.load_from_disk(EXCEL_PATH)
            print(f"[rased] Loaded {n} rows from {EXCEL_PATH}")
        except Exception as e:
            print(f"[rased] Could not auto-load Excel: {e}")
    else:
        print("[rased] No Excel found at startup — upload via POST /api/upload")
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

app.include_router(router)
