# Rased Chart Redesign — Implementation Notes (LightningChart JS)

Branch: `feature/raased-v0.2` · Library: `@lightningchart/lcjs` **v8.3.2**

## Goal

Make the Rased operational charts readable at a glance for non-technical
operators. One unified chart system across Today (hourly), Week, Month, and the
day-details left rail. All visible labels stay Arabic; code/comments English.

## Current chart components found

| File | Role | Data shape |
| --- | --- | --- |
| `HourlyForecastChart.tsx` | Today / 24h prediction curve (right panel, segment tabs) | `HourlyForecastPoint[]` `{hour, predicted}` via `fetchHourlyForecast` |
| `ForecastMiniChart.tsx` | Week/Month daily curve (actual + expected + last-year) | `ForecastSeriesPoint[]` `{date, predictedVehicles, actualVehicles?, prevYearActual?}` |
| `ForecastDualChart.tsx` | Legacy stacked actual/predicted per group | `ForecastPoint[]` (largely unused in the live panel) |
| `DayDetailsPanel.tsx` (`GroupRow`) | Left-rail per-group 24h sparkline | `HourlyForecastPoint[]` per (port,group,date) |

Consumers: `OperationalPanel.tsx` renders `ForecastMiniChart` (week/month) and
`HourlyForecastChart` (day); `page.tsx` renders `DayDetailsPanel`.

Helpers worth reusing: `lib/format.ts` (`formatNum` — Latin digits even in AR),
`lib/colors.ts` (`GROUP_ACCENTS`), `lib/peaks.ts`.

## New unified system

`features/rased/components/charts/`
- `chartTypes.ts` — `ChartPeriod`/`FlowType`/`MovementType`, `RasedChartSeries`, `RasedLightningChartProps`, centralized Arabic strings (`AR`).
- `chartFormat.ts` — number/label/hour/weekday formatters (wrap `formatNum`).
- `chartTheme.ts` — palette (spec §10) + dark/light resolved colors + font sizes.
- `RasedLightningChart.tsx` — the one client chart. lcjs loaded via dynamic
  `import()` inside `useEffect` (keeps it out of SSR/build), disposed on unmount.
  License read from `NEXT_PUBLIC_LCJS_LICENSE` (community license if unset).
  Graceful `<ChartFallback>` (static readable SVG) if lcjs can't init / no WebGL.

### lcjs v8 API used (verified against installed d.ts)
- `lightningChart({ license? })` → community license when omitted.
- `lc.ChartXY({ container, theme })`.
- `chart.addPointLineSeries({ pointShape })` → `PointLineAreaSeries`.
- data: `series.appendSamples({ x: number[], y: number[] })`.
- style: `setStrokeStyle(new SolidLine|DashedLine({thickness, fillStyle}))`,
  `setPointFillStyle(new SolidFill({color}))`, `setPointSize`, `setName`.
- axis: `getDefaultAxisX/Y`, `setTitle`, `setInterval`, `setTickStrategy(AxisTickStrategies.Empty/Numeric)`, `addCustomTick(UIElementBuilders.AxisTickMajor).setValue().setTextFormatter()`.
- tooltip: `chart.setCursorMode('show-all-interpolated')` → one result table with every series at the hovered X (satisfies §11). Series `.setName()` gives Arabic rows.

## Replaced / wrapped
- `HourlyForecastChart` → builds `RasedChartSeries[]`, renders `RasedLightningChart` (period `day`). Removed `٢٤ ساعة · توقع` wording; title `الحركة اليوم بالساعة`.
- `ForecastMiniChart` (non-compact) → `RasedLightningChart` (period `week`/`month`). Last-year toggle becomes the prominent button. Compact sparkline kept as-is (tiny inline SVG).
- `DayDetailsPanel` `GroupRow` → `RasedLightningChart` (period `day`, compact height) so left rail matches the right panel visually.

## QA harness
`/rased/qa/charts` → `ChartHarness` client component, deterministic mock data,
the 10 states from spec §4 (period × flow × movement, last-year on/off, dark/light).

## LightningChart limitations / decisions
- Each `ChartXY` = 1 WebGL context. Day-details can show up to 4; usually 1
  (filtered by `activeGroup`). Worst case ~5-6 live contexts — within browser limits. All charts dispose on unmount / prop change.
- Peak **callout** rendered as an HTML chip in the header (Arabic, crisp) rather
  than an in-canvas UI element — more readable, avoids fragile anchor math. Peak
  **marker** is an emphasised point on the canvas (`#F43F5E`).
- Community license shows a small LightningChart watermark; real deployments set `NEXT_PUBLIC_LCJS_LICENSE`.

## QA checklist status
- [x] `npm run lint` (tsc) — passes
- [x] `npm run build` (Next 16 / Turbopack) — passes; `/rased/qa/charts` in route table
- [x] harness route renders (200, 6 chart wrappers + Arabic titles in SSR HTML)
- [x] no `٢٤ ساعة · توقع` in Today — wording removed from `HourlyForecastChart`
- [x] hover shows all series — `setCursorMode('show-all')` + `setCursorFormatting` (Arabic header + per-series rows w/ unit)
- [x] last-year button — prominent header button, lime line, disabled+hint when no data
- [x] dispose on prop change — chart rebuilt on data signature change, disposed on unmount + click listener removed
- [ ] **Visual on staging** (WebGL render, dark+light, RTL, no overlap) — verify in browser after deploy
- [ ] **lcjs license on server** — community license may not cover the staging IP; set `NEXT_PUBLIC_LCJS_LICENSE` or the readable SVG fallback shows instead

## Update — Arabic rendering (architecture pivot)
**Root cause:** LightningChart draws text on its WebGL canvas with a glyph
layout that applies **no Arabic shaping and no bidi** — labels came out as
isolated, reversed letters ("عدد المسافرين" → "نيرفاسملا ددع"). HTML siblings
(the year button, peak chip) rendered fine, which confirmed it's lcjs canvas
text, not the font. Waiting on `document.fonts.ready` / forcing the font did
**not** help (the font was already correct).

**Fix:** lcjs now draws **only** the data — lines, point markers, peak marker —
with its axes collapsed (`setPadding(0)`, `axis.setThickness(0)`, Empty ticks,
`emptyLine` stroke). All Arabic (axis titles, X labels, tooltip) is an **HTML
overlay** the browser shapes correctly. Alignment is deterministic: the canvas
is inset by fixed gutter constants (`PAD_L/R/T/B`) and the overlay maps
data→pixels with the same gutters + the same axis intervals, so lines line up
with labels/crosshair/tooltip. Hover/crosshair/tooltip and drill-down are
handled in React over a transparent hit layer (lcjs cursor disabled). This also
removed the heavy `setCursorFormatting` / tick-style code.

## Notes / follow-ups
- Event dots on the week/month curve were dropped for clarity; events still surface in the day-details panel and the "أحداث مؤثرة" card. Palette reserves `events` (`#B78CFF`) if re-added later.
- Real panel uses fixed chart palette (actual teal / expected blue / last-year lime); the day-details rail keeps the per-direction accent on the dot + figures but the hourly line uses the same teal so left/right match.
- Light mode is wired + proven in the harness; the live panel defaults to dark (the product's primary theme).
