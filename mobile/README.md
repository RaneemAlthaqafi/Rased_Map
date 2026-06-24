# Rased Mobile

Native iOS + Android app for **Rased** — Saudi land-port traffic intelligence.
Arabic-first, RTL, built with Expo + React Native (New Architecture). It reads
from the **same FastAPI backend** the web app uses — never the web DOM, Docker
volumes, SMB shares, or Excel files.

> Scope: this is **Phase 1 (foundation slice)** — secure login, National
> Overview (map + KPIs), Port Detail, Day Details, and data-freshness. Resource
> Status (QMO), the Mu'een assistant, and the Admin/status screen are planned
> for later phases (the typed contracts for them already exist in `src/api`).

---

## Architecture at a glance

```
mobile/app           Expo Router routes (login, overview, port/[portCd], day/[date])
mobile/src/api       typed client (Bearer auth, 401→logout), endpoints, TanStack Query
mobile/src/auth      secure session (expo-secure-store), JWT expiry, biometric unlock
mobile/src/domain    ported web logic: ports, congestion, format, events, transforms
mobile/src/theme     brand design tokens, ThemeProvider (dark/light), Somar fonts
mobile/src/i18n      i18next (ar default) + RTL via I18nManager
mobile/src/ui        primitives (Text, Card, Button, Input, Badge, Segmented, Kpi)
mobile/src/components feature components (map, charts, freshness bar, lists)
```

### Why the app reads from the API, not the website
See [docs/architecture-note.md](docs/architecture-note.md). In short: the
FastAPI backend is the single source of truth; the web frontend is just another
client. Coupling mobile to the website (scraping/WebView) would inherit web
layout, break offline, and bypass auth. The app talks to one HTTPS edge → `/api`.

---

## Prerequisites

- Node 20+ and npm
- Expo tooling: `npx expo` (no global install needed)
- iOS: Xcode + iOS simulator (macOS only). Android: Android Studio + emulator.
- A reachable Rased backend edge (staging/prod) or the local dev compose.

## Setup

```bash
cd mobile
npm install
cp .env.example .env.staging   # then fill EXPO_PUBLIC_RASED_API_BASE_URL
```

### Environment

The app uses a single backend knob. Set it per profile (`.env.local`,
`.env.staging`, `.env.production` — all gitignored except `.env.example`):

| Var | Meaning |
| --- | --- |
| `EXPO_PUBLIC_RASED_API_BASE_URL` | The edge base. `/api` is appended by the client. The gateway publishes **port 8080**; production is at the **root**, staging under **`/staging`** — so prod = `https://<domain>` (or `http://<host>:8080`), staging = `http://<host>:8080/staging`. |
| `EXPO_PUBLIC_RASED_MAP_STYLE_URL` | Optional MapLibre style/tile URL. Blank → bundled offline fallback style. |
| `EXPO_PUBLIC_RASED_ENV` | `local` \| `staging` \| `production` (diagnostics label). |

> **You still need to supply the real host/DNS.** The gateway compose pins the
> port (8080) and path scheme (prod `/`, staging `/staging`) but not a domain —
> replace `<host>`/`<domain>` in `.env.staging` / `.env.production` with the
> machine running the gateway stack. For local on-device testing, point
> `.env.local` at your machine's **LAN IP** (not `localhost`, which a phone
> can't resolve) — the dev compose exposes the backend on host port 3000.
>
> **HTTP vs HTTPS / iOS ATS.** The edge serves plain HTTP on `:8080`. The app
> keeps internet traffic HTTPS-only but enables `NSAllowsLocalNetworking`, so
> same-LAN HTTP (e.g. `http://192.168.x.x:8080/staging`) works on iOS for
> testing. For production, front the edge with TLS and use an `https://` base.

To select a profile when starting Metro:

```bash
# macOS/Linux
EXPO_PUBLIC_RASED_API_BASE_URL=https://host:8080/staging npx expo start
# Windows PowerShell
$env:EXPO_PUBLIC_RASED_API_BASE_URL="https://host:8080/staging"; npx expo start
```

(Or use a dotenv loader / EAS env per your CI.)

## Run

```bash
npm run start       # Metro + dev menu
npm run ios         # build & run iOS (requires a dev build for MapLibre/secure-store)
npm run android     # build & run Android
```

> MapLibre, secure-store, reanimated, and gesture-handler are native modules, so
> a **development build** is required (Expo Go won't include them). Use
> `npx expo run:ios` / `run:android`, or build with EAS.

## Quality

```bash
npm run typecheck   # tsc --noEmit
npm run lint        # eslint
npm test            # jest (api client, transforms, congestion, format, freshness, jwt, RTL render)
```

## Builds (EAS)

```bash
npm i -g eas-cli
eas build --platform ios --profile production
eas build --platform android --profile production
eas submit -p ios   # / android
```

- **OTA** (`eas update`) is fine for JS-only fixes. Native dependency or
  permission changes (MapLibre, biometrics) require a **new build**.

## Data freshness & offline

- On launch and on foreground, the app polls `/api/health` + `/api/data-status`
  (~45s, foreground only) and shows a freshness bar: green = up to date, amber =
  stale (newest channel older than ~26h or a failed refresh), red = offline/never.
- `/api/data-status` is a small backend endpoint added for mobile (see the
  architecture note). It returns per-channel `last_modified` + a `data_version`
  fingerprint, so new uploads appear without rebuilding the app.
- TanStack Query persists its cache to AsyncStorage, so cold starts render
  last-known data immediately, then revalidate.
- **Honesty rule**: the app never shows simulated or stale values as real.
  Ports with no backend summary render a "no data" state; predictions are
  visually distinct from observed actuals.

## Security

- The JWT lives only in the OS keychain/keystore (`expo-secure-store`), never in
  AsyncStorage and never logged. There is **no refresh token** (backend design);
  near-expiry tokens force re-login, and any 401 clears the session.
- The app talks to one edge, never a container port directly. Internet traffic
  is HTTPS-only (iOS ATS arbitrary-loads off); plain HTTP is allowed only to
  LAN/`.local` hosts (`NSAllowsLocalNetworking`) for same-network staging.
- Recommended backend hardening (flagged, not changed by this app): tighten
  `RASED_CORS_ORIGINS` off `*`, and stop publicly exposing backend/frontend
  container ports in the app/staging compose.

## Troubleshooting

| Symptom | Fix |
| --- | --- |
| "EXPO_PUBLIC_RASED_API_BASE_URL is not configured" | Set the env var for the chosen profile and restart Metro. |
| Login works on web but not device | Phone can't reach `localhost`; use the machine LAN IP or the real edge. |
| Native module errors in Expo Go | Use a dev build (`expo run:*`) — MapLibre/secure-store aren't in Expo Go. |
| Arabic layout not mirrored after switching language | RN requires a reload to flip RTL; the app prompts you to reopen. |
| Map is blank | Set `EXPO_PUBLIC_RASED_MAP_STYLE_URL` to a reachable style, or rely on the offline fallback (markers still render). |
| TLS errors | The edge must present a valid cert; the app is HTTPS-only with no arbitrary-loads exception. |
