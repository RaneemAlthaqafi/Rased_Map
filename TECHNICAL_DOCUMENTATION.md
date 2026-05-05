# Rased — Technical Documentation

**Saudi Border Port Traffic Intelligence Platform**

Version 1.1 · Last Updated 2026-04-23

---

## Table of Contents

1. [System Overview](#1-system-overview)
2. [Architecture](#2-architecture)
3. [Data Schema](#3-data-schema)
4. [Backend Service](#4-backend-service)
5. [Frontend Application](#5-frontend-application)
6. [Deployment](#6-deployment)
7. [Configuration Reference](#7-configuration-reference)
8. [Operational Runbook](#8-operational-runbook)
9. [Troubleshooting](#9-troubleshooting)

---

## 1. System Overview

Rased is a map-first operational dashboard that ingests daily/hourly forecasting data for Saudi Arabia's land border ports and renders real-time congestion, volume, and multi-segment traffic intelligence.

### 1.1 Scope

- 11 active Saudi land border crossings (Al-Bath'ah, Salwa, Al-Raqei, Al-Khafji, Hala'at Ammar, Al-Durra, Al-Wadiah, King Fahd Causeway, Al-Haditha, etc.)
- Four traffic segments per port: Passenger Arrival, Passenger Departure, Cargo Import, Cargo Export
- Forecasting horizon: T+30 days with actual backfill when available
- Arabic (RTL) and English (LTR) UI with independent light/dark themes

### 1.2 Key Features

| Capability | Description |
|---|---|
| Excel/CSV upload | Accepts forecasting files with automatic schema detection |
| Map visualization | Leaflet-based with congestion heat, animated vehicle tracks |
| Operational panel | Per-port drill-down with forecast chart + KPIs + segment breakdown |
| Nationwide KPIs | Aggregated volumes, congestion filter, date-range selector |
| Admin portal | Separate `/admin` route for data upload and validation |

---

## 2. Architecture

### 2.1 High-Level Topology

```
┌─────────────────┐         ┌─────────────────┐
│  Frontend       │  HTTP   │  Backend        │
│  Next.js 14     │────────▶│  FastAPI        │
│  :3000 → :8080  │  CORS   │  :8000 → :3001  │
└─────────────────┘         └────────┬────────┘
                                     │
                                     ▼
                            ┌─────────────────┐
                            │  Volume         │
                            │  rased-data     │
                            │  (Excel/CSV)    │
                            └─────────────────┘
```

### 2.2 Technology Stack

**Backend**
- Python 3.12 (slim)
- FastAPI (ASGI, uvicorn)
- pandas 2.x + openpyxl (Excel parsing)
- In-memory DataFrame store with threading lock

**Frontend**
- Next.js 14.2 (App Router, standalone build)
- TypeScript 5 (strict)
- Leaflet + leaflet.heat (map rendering)
- Custom SVG chart components (no external charting library)

**Deployment**
- Docker multi-stage builds
- Docker Compose v2
- Published images: `raneemalan/rased-backend:latest`, `raneemalan/rased-frontend:latest`

---

## 3. Data Schema

Rased supports two Excel/CSV schemas simultaneously. The parser auto-detects which schema is present via column aliases.

### 3.1 Schema v1 — Legacy Daily Forecast

| Column | Type | Aliases | Notes |
|---|---|---|---|
| `DATE` | Date | DATE, DATES, DT, التاريخ | ISO or M/D/YYYY |
| `PORT_CD` | Integer | PORT_CD, PORT_CODE, PORTCD, رمز_المنفذ | Port identifier |
| `PORT_NAME` | String | PORT_NAME, PORTNAME, PORT | |
| `LATITUDE` | Float | LAT, LATITUDE | Optional |
| `LONGITUDE` | Float | LNG, LON, LONGITUDE | Optional |
| `SEGMENT` | String | SEG, SEGMENT, القطاع | e.g., ركاب, شحن |
| `GROUP` | Integer 1–4 | GROUP, GROUP_ID | 1=Pax In, 2=Pax Out, 3=Cargo In, 4=Cargo Out |
| `PREDICTED` | Float | PREDICTED, BEST PREDICTIONS # | Daily forecast |
| `ACTUAL` | Float | ACTUAL, ACTUALS | Nullable for future dates |
| `VOLUME` | Float | VOLUME, VOL, TOTAL_VOLUME, الحجم | Legacy daily volume |

### 3.2 Schema v2 — Hourly Transaction-Type Forecast

| Column | Type | Aliases | Notes |
|---|---|---|---|
| `DDATE` | Date | DDATE (mapped to DATE) | `5-Apr-26` format |
| `DATETIME` | String | — | SAS format `05APR2026:00:00:00` |
| `GGROUP` | Integer 1–4 | GGROUP (mapped to GROUP) | Same semantics as v1 |
| `HHOUR` | Integer 0–23 | HHOUR (mapped to HOUR) | Triggers hourly dedup |
| `PORT_CD` | Integer | PORT_CD | |
| `PORT_NAME` | String | PORT_NAME | Arabic name |
| `LATITUDE`, `LONGITUDE` | Float | | Coordinates included |
| `SEGMENT` | String | SEGMENT | شحن / ركاب |
| `FF` | Float | FF (mapped to PREDICTED) | **Daily total forecast** (constant across hours) |
| `LLOWER` | Float | LLOWER (mapped to CFE_LOWER) | Lower CI bound |
| `UUPPER` | Float | UUPPER (mapped to CFE_UPPER) | Upper CI bound |
| `RATIO` | Float | — | Hour-of-day distribution weight |
| `total_PREDICT` | Float | — | Hourly prediction (= FF × RATIO) |
| `TRAN_TYPE_NAME` | String | — | AEO / Transit / Regular |
| `PREDICT` | Float | — | Per-transaction-type hourly value |
| `tType` | String | — | Import / Export |
| `ARRIVAL`, `DEPARTURE` | String | — | Country names |

**Important:** Schema v2 is hourly with ~72 rows per port per group per day (24 hours × 3 transaction types). The parser deduplicates to one row per `DATE × PORT_CD × GROUP` because `FF`, `LLOWER`, `UUPPER` are daily constants.

### 3.3 Group Semantics

| Group | Direction | Segment | Arabic Label | English Label |
|---|---|---|---|---|
| 1 | in | passengers | قدوم | Passenger Arrival |
| 2 | out | passengers | مغادرة | Passenger Departure |
| 3 | in | cargo | استيراد | Cargo Import |
| 4 | out | cargo | تصدير | Cargo Export |

### 3.4 Date Parsing Strategy

The parser `_try_parse_dates()` attempts formats in sequence and accepts the first that resolves ≥80% of values:

1. Pandas auto-detect (`dayfirst=False`)
2. `%d-%b-%y` (e.g., `5-Apr-26`)
3. `%d-%b-%Y`
4. `%m/%d/%Y`
5. `%Y-%m-%d`
6. `%d/%m/%Y`

---

## 4. Backend Service

### 4.1 Directory Layout

```
backend/
├── app/
│   ├── main.py              # FastAPI entry, lifespan, CORS
│   ├── config.py            # Env vars, paths
│   ├── api/
│   │   └── router.py        # All HTTP endpoints
│   ├── models/
│   │   └── schemas.py       # Pydantic response models
│   └── services/
│       ├── data_store.py    # In-memory DataFrame + thread lock
│       └── excel_parser.py  # Schema detection, aliasing, dedup
├── requirements.txt
└── Dockerfile
```

### 4.2 API Endpoints

Base URL: `http://<host>:3001/api`

| Method | Path | Purpose | Response |
|---|---|---|---|
| GET | `/health` | Liveness + data-loaded flag | `{ status, data_loaded, rows, has_forecast }` |
| POST | `/upload` | Upload .xlsx or .csv | `UploadResult` |
| GET | `/ports` | All ports in uploaded data | `PortMeta[]` |
| GET | `/ports/summary` | Aggregated per-port stats | `PortSummary[]` |
| GET | `/traffic/daily` | Daily volume records (v1 schema) | `DailyTraffic[]` |
| GET | `/heatmap` | Last-7-day intensity points | `HeatmapPoint[]` |
| GET | `/forecast` | Per-day actual + predicted by group | `ForecastPoint[]` |

### 4.3 Request/Response Examples

**Upload**

```bash
curl -X POST http://localhost:3001/api/upload \
  -F "file=@forecast_2026.xlsx"
```

```json
{
  "status": "ok",
  "rows_parsed": 990,
  "ports_found": 11,
  "date_range": "2026-04-05 → 2026-05-04",
  "segments": ["شحن", "ركاب"],
  "has_forecast": true
}
```

**Forecast Query**

```bash
curl "http://localhost:3001/api/forecast?port_cd=31&group=3"
```

```json
[
  {
    "port_cd": 31,
    "date": "2026-04-05",
    "group": 3,
    "direction": "in",
    "segment": "cargo",
    "predicted": 6207.0,
    "actual": null
  }
]
```

### 4.4 Data Store Lifecycle

1. **Startup** — `lifespan()` scans `/app/data/` for the newest `.xlsx` or `.csv` (by `mtime`) and loads it into memory.
2. **Upload** — overwrites the persisted file and reloads the DataFrame.
3. **Queries** — execute on a copy of the DataFrame under a `threading.Lock`.
4. **Restart** — volume-mounted data persists; data re-loads automatically on container restart.

### 4.5 Error Handling

- Invalid date values → coerced to NaT, dropped from DataFrame.
- Missing `DATE` column → parser tries the next Excel sheet.
- All sheets invalid → `ValueError` with the last-sheet error surfaced in the HTTP 500 response.
- Hourly dedup assumes `FF` is constant per `DATE × PORT_CD × GROUP`; the first occurrence wins.

---

## 5. Frontend Application

### 5.1 Route Structure

| Route | Purpose |
|---|---|
| `/` | Redirect landing (static) |
| `/rased` | Main map dashboard |
| `/admin` | Data upload and validation portal |

### 5.2 Data Flow

```
useRealData() hook
 ├─ GET /api/health  →  backendReady flag
 ├─ GET /api/ports/summary  →  snapshots (per-port aggregates)
 ├─ GET /api/heatmap  →  heat points
 └─ buildState(portCd, timeframe, date)
     ├─ GET /api/traffic/daily (v1)
     └─ Fallback: simulator.buildOperationalState()

OperationalPanel component
 └─ GET /api/forecast?port_cd=X  →  forecastRows
     └─ mergedSeries() / groupRowsToSeries() → SVG charts
```

### 5.3 Chart Rendering

All charts are hand-rolled SVG (no charting library dependency). The `ForecastMiniChart` component renders a single merged chart with:

- Actual line — solid teal `#4FBBBD`, 2.2px stroke
- Predicted line — dashed orange `#F08C3A`, 1.6px stroke, `5 3` dash pattern
- Area fill under predicted at 7% opacity
- Today vertical marker — yellow `#FABB33` dashed
- Crosshair hover with synchronized actual + predicted value readout

### 5.4 Panel Segmentation Logic

| Tab | Chart Content | Accent Color |
|---|---|---|
| عام (General) | All groups aggregated by date | Orange |
| قدوم (Arrival) | Group 1 only | Orange `#F08C3A` |
| مغادرة (Departure) | Group 2 only | Orange `#F08C3A` |
| استيراد (Import) | Group 3 only | Amber `#FABB33` |
| تصدير (Export) | Group 4 only | Amber `#FABB33` |

### 5.5 Internationalization

- Locale provider at `src/lib/i18n/context.tsx`
- Numbers formatted via `formatCompact` / `formatNum` with Arabic-Indic digits in Arabic mode
- Dates use `ar-SA-u-ca-gregory` calendar (Gregorian months, Arabic day names)

---

## 6. Deployment

### 6.1 Production Deployment (Docker Hub Images)

Create `docker-compose.yml`:

```yaml
services:
  backend:
    image: raneemalan/rased-backend:latest
    container_name: rased-backend
    ports:
      - "3001:8000"
    environment:
      - PYTHONUNBUFFERED=1
      - RASED_DATA_DIR=/app/data
      - RASED_CORS_ORIGINS=*
    volumes:
      - rased-data:/app/data
    healthcheck:
      test: ["CMD", "python", "-c", "import urllib.request; urllib.request.urlopen('http://localhost:8000/api/health', timeout=10)"]
      interval: 30s
      timeout: 10s
      retries: 5
      start_period: 15s
    networks:
      - rased-network
    restart: always

  frontend:
    image: raneemalan/rased-frontend:latest
    container_name: rased-frontend
    ports:
      - "8080:3000"
    environment:
      - NODE_ENV=production
    healthcheck:
      test: ["CMD-SHELL", "wget -qO- http://127.0.0.1:3000/ >/dev/null 2>&1 || exit 1"]
      interval: 30s
      timeout: 10s
      retries: 5
      start_period: 30s
    networks:
      - rased-network
    depends_on:
      backend:
        condition: service_healthy
    restart: always

networks:
  rased-network:
    driver: bridge

volumes:
  rased-data:
    driver: local
```

Launch:

```bash
docker-compose pull
docker-compose up -d
```

Access:
- Dashboard: `http://localhost:8080/rased`
- Admin: `http://localhost:8080/admin`
- API: `http://localhost:3001/api/health`

### 6.2 Building From Source

```bash
git clone <repo>
cd Rassed_Map

# Backend
docker build -t raneemalan/rased-backend:latest ./backend

# Frontend (use --no-cache after code changes)
docker build --no-cache -t raneemalan/rased-frontend:latest ./frontend

# Push
docker push raneemalan/rased-backend:latest
docker push raneemalan/rased-frontend:latest
```

### 6.3 Port Mapping Summary

| Service | Host Port | Container Port | Public-facing |
|---|---|---|---|
| Frontend | 8080 | 3000 | Yes |
| Backend | 3001 | 8000 | Yes (API clients) |

Changing these requires updating both `docker-compose.yml` and `NEXT_PUBLIC_API_URL` if the backend is reachable at a non-default URL.

---

## 7. Configuration Reference

### 7.1 Backend Environment Variables

| Variable | Default | Purpose |
|---|---|---|
| `PYTHONUNBUFFERED` | `1` | Flush logs immediately |
| `RASED_DATA_DIR` | `/app/data` | Persistent upload directory |
| `RASED_CORS_ORIGINS` | `*` | Comma-separated CORS allowlist |

### 7.2 Frontend Environment Variables

| Variable | Default | Purpose |
|---|---|---|
| `NODE_ENV` | `production` | Next.js mode |
| `NEXT_PUBLIC_API_URL` | `<host>:3001` (runtime) | Explicit backend URL (optional) |

The frontend auto-derives the API base at runtime:

```
`${window.location.protocol}//${window.location.hostname}:3001`
```

Set `NEXT_PUBLIC_API_URL` only when the backend is not co-hosted on port 3001 of the same origin.

---

## 8. Operational Runbook

### 8.1 Initial Data Load

1. Open `http://localhost:8080/admin`
2. Click "Choose File" and select a `.xlsx` or `.csv` matching Schema v1 or v2
3. Confirm the response shows `rows_parsed > 0` and `ports_found` matches expectations
4. Navigate to `/rased` — the dashboard should reflect the uploaded data within 2 seconds

### 8.2 Replacing Data

Re-uploading via `/admin` overwrites the previous file. The in-memory store refreshes immediately; no restart required.

### 8.3 Verifying Health

```bash
curl http://localhost:3001/api/health
```

Expected response when data is loaded:

```json
{ "status": "ok", "data_loaded": true, "rows": 990, "has_forecast": true }
```

### 8.4 Container Logs

```bash
docker logs -f rased-backend
docker logs -f rased-frontend
```

Key backend log lines:
- `[rased] Loaded <N> rows from <path>` — successful startup load
- `[excel_parser] Parsed sheet '<name>': <N> rows` — successful file parse
- `[rased] No data file found at startup` — fresh volume, awaiting upload

---

## 9. Troubleshooting

### 9.1 Upload Returns 500

**Symptom:** POST `/api/upload` returns HTTP 500.

**Diagnosis:**
```bash
docker logs rased-backend --tail 50
```

**Common causes:**
| Error Fragment | Cause | Fix |
|---|---|---|
| `column 'DATE' not found` | Header row deeper than row 20 or schema mismatch | Verify the Excel has one of: DATE, DDATE, التاريخ |
| `all values are invalid` | Date format unsupported | Ensure dates match one of the 6 supported formats (see §3.4) |
| `No sheets found` | Corrupted Excel | Re-export the workbook |

### 9.2 Dashboard Shows Simulation Data (Not Real Data)

**Symptom:** Port volumes look identical across runs, or obviously synthetic.

**Diagnosis:** The frontend falls back to simulation when `/api/health` returns `data_loaded: false`.

**Fix:**
1. Confirm file is uploaded: `curl http://localhost:3001/api/health`
2. If `data_loaded: false`, re-upload via `/admin` and watch backend logs.

### 9.3 Segment Tabs Show Identical Values

**Symptom:** قدوم, مغادرة, استيراد, تصدير all display the same numbers.

**Cause:** `forecastRows` is empty (backend returned `[]`), so the frontend falls back to group-scaled simulation. The scaling is port-specific but deterministic — identical port behaviors will produce similar values.

**Fix:** Upload a file with a proper `GROUP` / `GGROUP` column. Verify with:
```bash
curl "http://localhost:3001/api/forecast?port_cd=31" | jq '. | group_by(.group) | length'
# Expect: 4
```

### 9.4 Health Check Fails / Frontend Never Starts

**Symptom:** `docker ps` shows frontend stuck in `starting` state.

**Cause:** Backend healthcheck URL misconfigured (common in hand-edited compose files). The healthcheck must target `localhost:8000` **inside the container**, not the mapped host port.

**Fix:** Verify the `healthcheck.test` line in `docker-compose.yml` reads:
```yaml
test: ["CMD", "python", "-c", "import urllib.request; urllib.request.urlopen('http://localhost:8000/api/health', timeout=10)"]
```

### 9.5 CORS Errors in Browser Console

**Symptom:** `Access-Control-Allow-Origin` errors when loading `/rased`.

**Fix:** Set `RASED_CORS_ORIGINS=*` in the backend service environment, or list the exact frontend origin:
```yaml
- RASED_CORS_ORIGINS=http://localhost:8080,http://127.0.0.1:8080
```

### 9.6 Hourly Data Appears as 24× Duplicated Rows

**Symptom:** Forecast chart shows the same value repeated 24 times per day.

**Cause:** Parser did not detect `HHOUR` column and skipped deduplication.

**Fix:** Ensure the Excel column is named exactly `HHOUR` (case-insensitive). The alias resolver maps `HHOUR` → `HOUR` internally, which triggers the dedup branch.

---

## Appendix A — Port Master List

| Code | Arabic Name | English Name | Neighbor |
|---|---|---|---|
| 31 | البطحاء | Al-Bath'ah | UAE |
| 35 | الرقعي | Al-Raqei | Kuwait |
| 41 | سلوى | Salwa | Qatar |
| 44 | الخفجي | Al-Khafji | Kuwait |
| 51 | حالة عمار | Hala'at Ammar | Jordan |
| 54 | الدرة | Al-Durra | Jordan |
| 66 | الوديعة | Al-Wadiah | Yemen |
| 83 | جسر الملك فهد | King Fahd Causeway | Bahrain |
| 95 | الحديثة | Al-Haditha | Jordan |

## Appendix B — Image Digests (as of 2026-04-23)

- Backend: `raneemalan/rased-backend:latest` → `sha256:b7dcf361…`
- Frontend: `raneemalan/rased-frontend:latest` → `sha256:96d7579c…`

## Appendix C — Known Limitations

1. **In-memory store** — The backend holds the full DataFrame in RAM. At 1M rows this will exceed 500 MB. Migrate to a columnar store (DuckDB / Parquet) before scaling beyond pilot.
2. **Single-writer uploads** — Concurrent uploads race on the file path. Add a write lock or queue in the next revision.
3. **No authentication** — `/admin` is currently unprotected. Wrap behind a reverse proxy with basic auth for production.
4. **Hourly columns ignored** — The parser discards `HHOUR` granularity after dedup. Hour-level visualization is a future enhancement.

---

*End of document.*
