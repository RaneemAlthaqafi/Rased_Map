"""
Rased backend configuration.
"""
import os
from pathlib import Path

# Persistent data directory — mounted as a Docker volume so uploads survive
# container restarts.
DATA_DIR = Path(os.getenv("RASED_DATA_DIR", str(Path(__file__).resolve().parent.parent / "data")))
DATA_DIR.mkdir(parents=True, exist_ok=True)

# Where the latest uploaded Excel is stored (overwritten on each upload).
EXCEL_PATH = DATA_DIR / "traffic_data.xlsx"

# CORS origins allowed by the API. In production, narrow this to the frontend
# domain only.
CORS_ORIGINS: list[str] = os.getenv("RASED_CORS_ORIGINS", "http://localhost:3000,http://localhost:3123").split(",")
