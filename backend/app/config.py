"""
Rased backend configuration.
"""
import os
from pathlib import Path

# Persistent data directory — mounted as a Docker volume so uploads survive
# container restarts.
DATA_DIR = Path(os.getenv("RASED_DATA_DIR", str(Path(__file__).resolve().parent.parent / "data")))
DATA_DIR.mkdir(parents=True, exist_ok=True)
DATABASE_PATH = Path(os.getenv("RASED_TRAFFIC_DB_PATH", str(DATA_DIR / "traffic-history.sqlite3")))

# QMO resource-board exports are mounted separately from user uploads.
# Do not create this directory on startup: missing mounts should degrade to
# empty QMO responses instead of failing the app boot.
QMO_DATA_DIR = Path(os.getenv("RASED_QMO_DATA_DIR", "/app/qmo-data"))

# Admin-uploaded QMO data lives with the normal persistent app data so it
# survives staging container recreates the same way traffic/actual/event uploads
# do. The mounted QMO directory above remains a read fallback for shared exports.
QMO_UPLOAD_DIR = Path(os.getenv("RASED_QMO_UPLOAD_DIR", str(DATA_DIR / "qmo-data")))

# QMO CSVs bundled with the backend image (backend/qmo-seed). Read as the last
# fallback so the resource table works out of the box from the shipped files,
# while any admin upload or mounted export still takes precedence.
QMO_SEED_DIR = Path(os.getenv("RASED_QMO_SEED_DIR", str(Path(__file__).resolve().parent.parent / "qmo-seed")))

# Mu'een v2 assistant runtime.
#
# Numeric answers are derived from deterministic QMO tools — never from the LLM.
# When configured, an on-prem Qwen runtime (vLLM OpenAI-compatible API on the
# RTX 4090 host) is used only for:
#   - intent understanding fallback
#   - Arabic response generation
#   - summarization, explanation, definitions
#   - conversational smoothness
#
# Every number in the final answer must come from a trusted tool result. The
# pipeline post-validates the LLM output and falls back to the deterministic
# answer if the model invents a number or references a different port.


def _bool_env(name: str, default: bool) -> bool:
    raw = os.getenv(name)
    if raw is None or raw == "":
        return default
    return raw.strip().lower() in {"1", "true", "yes", "on"}


QMO_ASSISTANT_ENABLED = _bool_env("QMO_ASSISTANT_ENABLED", True)

# LLM runtime — vLLM is the staging primary; ollama is only a dev-machine POC.
QMO_LLM_ENABLED = _bool_env("QMO_LLM_ENABLED", False)
QMO_LLM_PROVIDER = os.getenv("QMO_LLM_PROVIDER", "vllm").strip().lower() or "vllm"
QMO_LLM_BASE_URL = os.getenv("QMO_LLM_BASE_URL", "http://<on-prem-llm-host>:8000/v1")

# Pin the exact Hugging Face snapshot revision/commit before deployment.
# Do not rely on floating "latest". Operators set this from the model card
# (e.g. a 40-char commit SHA) so the staging build is reproducible.
QMO_LLM_MODEL = os.getenv("QMO_LLM_MODEL", "Qwen/Qwen3-32B")
QMO_LLM_MODEL_REVISION = os.getenv("QMO_LLM_MODEL_REVISION", "").strip()
QMO_LLM_FALLBACK_MODEL = os.getenv("QMO_LLM_FALLBACK_MODEL", "Qwen/Qwen3-14B")

QMO_LLM_API_KEY = os.getenv("QMO_LLM_API_KEY", "").strip()
QMO_LLM_TIMEOUT_SECONDS = float(os.getenv("QMO_LLM_TIMEOUT_SECONDS", "20"))
QMO_LLM_MAX_TOKENS = int(os.getenv("QMO_LLM_MAX_TOKENS", "700"))
QMO_LLM_TEMPERATURE = float(os.getenv("QMO_LLM_TEMPERATURE", "0.2"))

# RAG is OFF by default in staging. When enabled later, it MUST NOT be used for
# numeric QMO answers — only for approved policy/context/definitions material.
QMO_RAG_ENABLED = _bool_env("QMO_RAG_ENABLED", False)
QMO_VECTOR_STORE = os.getenv("QMO_VECTOR_STORE", "qdrant").strip().lower() or "qdrant"
QMO_EMBEDDING_MODEL = os.getenv("QMO_EMBEDDING_MODEL", "qwen3-embedding").strip()
QMO_RERANKER_MODEL = os.getenv("QMO_RERANKER_MODEL", "qwen3-reranker").strip()

# Where the latest uploaded Excel is stored (overwritten on each upload).
EXCEL_PATH = DATA_DIR / "traffic_data.xlsx"

# Separate file for daily-actuals (second upload channel).
ACTUALS_PATH = DATA_DIR / "actuals.xlsx"

# Daily-aligned canonical forecast file (PROD_BEST_FORECAST + CI bands).
ALIGNED_PATH = DATA_DIR / "aligned_forecast.xlsx"

# Holidays / regional events dataset (drives the "why is there congestion?" panel).
EVENTS_PATH = DATA_DIR / "events.xlsx"

# Map each port to the set of countries whose holidays/events plausibly drive
# its traffic. KSA + the neighbour facing the crossing, plus the regional
# bucket "ME" which covers cross-border-business events (LEAP, WPC etc.).
PORT_COUNTRY_MAP: dict[int, list[str]] = {
    31: ["UAE", "KSA", "ME"],       # Al-Bath'ah
    35: ["Kuwait", "KSA", "ME"],    # Al-Raqei
    41: ["Qatar", "KSA", "ME"],     # Salwa
    44: ["Kuwait", "KSA", "ME"],    # Al-Khafji
    51: ["Jordan", "KSA", "ME"],    # Hala'at Ammar
    54: ["Jordan", "KSA", "ME"],    # Al-Durra
    66: ["KSA", "ME"],              # Al-Wadiah (Yemen not represented)
    83: ["Bahrain", "KSA", "ME"],   # King Fahd Causeway
    95: ["Jordan", "KSA", "ME"],    # Al-Haditha
}

# CORS origins allowed by the API. In production, narrow this to the frontend
# domain only.
# Allow all origins so any device on the local network can access the API.
# In production, narrow this to specific domains.
CORS_ORIGINS: list[str] = ["*"]
