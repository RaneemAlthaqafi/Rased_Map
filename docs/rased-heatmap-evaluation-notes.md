# Rased Heatmap — Evaluation + Improvement Notes

Branch: `feature/raased-v0.2`

## Current implementation
`features/rased/components/RasedMap.tsx` — **Leaflet** + **leaflet.heat**, Carto
dark/light basemap. Heavily hardened already: canvas `willReadFrequently`
patch, detach-on-move / redraw-on-idle, retry passes, dispose on unmount,
zoom-responsive `radius/blur/minOpacity`, filter-aware per-port halos, custom
port markers + hover tooltips + country labels. Selected port pans gently;
heat detaches during selection.

Heat data: 11 port points → each expanded into a 9-point halo (`buildHeatPoints`).
Intensity was `snap.heatIntensity` (real data: `totalDaily / maxVolume` from
`useRealData.ts`) — i.e. **raw size**, so a big free-flowing port looked hot.

## LightningChart decision gate
| Q | A |
| --- | --- |
| Improves clarity vs current map? | No — current map is already clear. |
| Preserves interactive map? | Only as a fragile overlay tracking Leaflet pan/zoom pixel-for-pixel (the alignment problem that broke the charts). |
| Works with our data? | No — geo-heat wants a **dense grid**; we have **11 points** → would need synthetic/fake grid → less realistic. |
| Static predefined map OK? | No — Raised needs live Leaflet pan/zoom/markers. |
| Licensing / fallback? | Same trial-watermark + WebGL-fallback burden as the charts. |
| Improves UX or adds complexity? | Complexity only. |

**Decision: Option C — keep Leaflet, improve the heatmap.** No LightningChart on
the map, so none of the chart-saga failure modes (Arabic shaping/bidi, WebGL
alignment, blank canvas, watermark) can recur.

## Changes made (RasedMap.tsx + rased.css)
1. **Calmer ramp** (no orange): teal (low) → cyan (medium) → violet (elevated) →
   red (high) → small **white-hot core** (severe). Matches the theme; severe is a
   tight bright core, not a giant red blob.
2. **Congestion-led intensity** (`computeHeatIntensity`): `congestion*0.62 +
   volume*0.30`, floored at 0.18. Heat now reads operational pressure — a
   congested crossing runs hot; a large free-flowing one stays cool. Computed
   from the existing snapshot (`congestionScore` + `heatIntensity`); **no data-layer
   change**.
3. **Cleaner rendering**: tighter radius + less blur + lower minOpacity →
   defined concentrations with a readable core instead of a soft wash that hides
   the basemap.
4. **Better markers**: glossy congestion-coded dot, white rim, soft shadow; an
   **attention pulse** on high/severe ports (disabled under
   `prefers-reduced-motion`); brighter white ring + glow on the selected port so
   it never gets buried under heat.

Unchanged: all the hardened heat lifecycle (detach/redraw/dispose/retry),
markers/tooltips/labels, framing, theme toggle, container/service/route/port.

## Not done (deliberate / follow-up)
- **No LightningChart** (see gate).
- **No heat legend** re-added — the team replaced it with the map clock widget;
  left as-is.
- **Flow/movement/timeframe filters** (مسافرين/شاحنات/قدوم/…): the map snapshot
  is per-port "today" and doesn't carry that breakdown; wiring it would touch the
  data layer + page. The level filter (all/low/…/severe) already filters the heat.
  Flagged as a future data-layer task.

## QA
- `npm run lint` (tsc) — pass
- `npm run build` — via CI (GitHub Actions)
- Manual: map loads, markers clickable, selected port distinct, dark/light
  readable, heat doesn't bury labels — verify on staging.
