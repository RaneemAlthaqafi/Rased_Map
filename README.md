# Rased Map

Live Saudi border-port traffic intelligence. Map-first, aviation-tracker inspired. Targets the 11 Saudi land ports with:


## Stack

- Next.js 14 (app router) · React 18 · TypeScript
- Tailwind CSS
- Leaflet + leaflet.heat

## Run

```bash
cd frontend
npm install
npm run dev
# open http://localhost:3000 → auto-redirects to /rased
```

## Layout

```
frontend/src/
├── app/
│   ├── layout.tsx            App shell + metadata
│   ├── Providers.tsx         LangProvider + dir wrapper
│   ├── page.tsx              Redirects to /rased
│   ├── globals.css           Imports rased.css
│   └── rased/page.tsx        Rased homepage composition
├── features/rased/
│   ├── data/ports.ts         Authoritative 11-port master data
│   ├── types/index.ts        Strongly typed domain model
│   ├── sim/
│   │   ├── random.ts         Seeded PRNG helpers
│   │   └── simulator.ts      Rule-based hourly / daily / forecast / resources
│   ├── api/useRased.ts       React hooks (hourly refresh, no network)
│   ├── lib/format.ts         Locale/number/date helpers
│   ├── styles/rased.css      All Rased styles
│   └── components/           RasedMap, OperationalPanel, DailyCard,
│                             ForecastMiniChart, ShiftCard, LaneAllocationList,
│                             NationwideKpiBar, TimeframeStrip, RasedHeader
└── lib/i18n/context.tsx      LangProvider (ar/en toggle)
```

## Data truth

- The frontend simulation is rule-based and seeded so repeated views of the same port/date are stable.
- Historical data before 2026-01-01 is flagged unavailable — the data team is still restoring 2024+ history upstream. The UI surfaces this gracefully instead of inventing numbers.
- No two-digit-year formatting anywhere.
- Forecasting presentation only — this repo does not modify any upstream forecasting model.

### Admin resource defaults

In `/admin`, use **Port Capacity & Employee Defaults** to upload `real_port` and/or
`real_employee` CSV files (UTF-8, up to 10 MB per file). The form lists the required
columns. Each selected file replaces its complete baseline dataset across all
ports, so include every port you want to retain. Both files are validated before
saving and are committed together; invalid uploads leave existing inputs intact.
Uploaded defaults persist in the QMO database and are used by new scenarios.
Existing custom scenarios retain their settings. Baseline calculation results are
cleared after an upload; select the baseline and recalculate in `/qmo` to refresh
operational results.

The multipart endpoint is `POST /api/upload/qmo-resources`, with optional file
fields `real_port` and `real_employee` (at least one required).
