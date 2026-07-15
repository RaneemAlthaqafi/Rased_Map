# Architecture note — why Rased Mobile reads the backend API, not the website

## Decision

Rased Mobile is a **native API client** of the existing FastAPI backend. It does
**not** scrape the Next.js web frontend, embed it in a WebView, or read any data
source the backend reads (Docker volumes, SMB shares, mounted Excel/CSV, QMO
files). Web and mobile are peer clients of one backend, reached through a single
HTTPS edge (Caddy) at `…/api`.

```
                ┌──────────────┐
   Web (Next)   │              │
   ───────────▶ │  Caddy edge  │ ──▶  FastAPI backend  ──▶  /app/data (volume),
   Mobile (RN)  │  (HTTPS)     │       (single source         QMO files, ingestor
   ───────────▶ │              │        of truth)             drop, RPA exports
                └──────────────┘
```

## Why not the website / WebView

- **Stability of contract.** The HTTP API has explicit, typed shapes
  (Pydantic models). The web DOM is a presentation detail that changes with
  every redesign; coupling to it makes the app brittle.
- **Native UX.** Thumb-first navigation, native bottom sheets, gestures,
  haptics, safe areas, offline cache, and biometric unlock are impossible to do
  well inside a WebView of a desktop-oriented dashboard.
- **Security.** The app authenticates with the same `/api/auth/login` bearer
  flow and stores the token in the OS keychain. A WebView would either re-expose
  web cookies/localStorage or bypass the intended auth path.
- **Offline & freshness.** A native client can persist a typed cache and show a
  precise "last updated / stale / offline" state; a WebView cannot.
- **Performance.** Filtered endpoints (`port_cd`, `date_from/to`, `limit`) keep
  payloads small; the app never pulls bulk datasets.

A mobile web **PWA** could be a separate, documented fallback — but it is not
the native app strategy.

## Backend change introduced for mobile: `/api/data-status`

The existing `/api/health` reports which channels are loaded and their row
counts, but **no timestamps or version** — so a client cannot tell whether the
data it sees is fresh or how old it is. We added one small, public (no-auth, like
`/api/health`) endpoint:

`GET /api/data-status` →
```jsonc
{
  "status": "ok",
  "data_version": "<16-hex fingerprint>",   // changes when any channel changes
  "server_time": "<ISO8601 UTC>",
  "any_loaded": true,
  "channels": {
    "predictions": { "loaded": true, "rows": 1234,
                     "last_modified": "<ISO8601 UTC>", "source": "traffic_data.csv",
                     "date_range": "2026-01-01–2026-06-01" },
    "actuals":  { ... }, "aligned": { ... }, "events": { ... }, "qmo_lanes": { ... }
  }
}
```

It derives `last_modified` from the on-disk file backing each channel (mirroring
the loader's `.xlsx`/`.csv` newest-wins resolution in `app/main.py`) and a
`data_version` fingerprint over `(source, mtime, rows)` per channel. The mobile
freshness bar polls this (foreground only) and detects new uploads by a change
in `data_version` — **no app rebuild required**. It contains no row-level data,
so leaving it unauthenticated is safe and lets the bar work pre-login.

Implementation: `backend/app/api/router.py` (`data_status()` + `_channel_status`
/ `_resolve_channel_file` helpers), tested in `backend/tests/test_data_status.py`.

## Honesty guarantee

The backend never fabricates values. The web app shows a seeded simulator,
visually muted, only when real data is absent (`isReal !== true`). Mobile keeps
the same rule but **does not simulate**: ports without a backend summary render a
clear "no data" state, predictions are drawn distinctly from observed actuals,
and the QMO/Mu'een surfaces (later phases) will always attribute numbers to the
QMO tools. No simulated or stale value is ever presented as real operational data.
