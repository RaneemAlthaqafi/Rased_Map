"use client";

import { useMemo, useState } from "react";
import type { RasedLightningChartProps, RasedChartSeries } from "./chartTypes";
import { AR, chartText } from "./chartTypes";
import { resolveColors, CHART_PALETTE, CHART_LINE } from "./chartTheme";
import { chartNum } from "./chartFormat";

/**
 * The one Rased chart. Drives Today (hourly), Week, Month and the day-details
 * left rail so they never drift visually.
 *
 * Rendered as SVG lines + HTML chrome (NOT LightningChart's WebGL canvas, which
 * can't shape Arabic, can't be pixel-aligned to an HTML overlay, and stamps a
 * watermark). Everything that maps to data — lines, markers, peak, gridlines,
 * crosshair, dots — lives inside one inner "plot-area" box and is positioned by
 * percent of that box, so the lines and the dots are guaranteed to coincide.
 * Axis labels/titles sit in the surrounding gutters (which the area is inset
 * by), so they line up with the data too.
 */

// Plot gutters (px): the area box is inset from the plot by these, and the axis
// labels live in them.
const PAD_L = 58;
const PAD_R = 16;
const PAD_T = 14;
const PAD_B = 46;
const VB = 1000; // SVG user-space; preserveAspectRatio="none" stretches to fill.

export function RasedLightningChart(props: RasedLightningChartProps) {
  const {
    series,
    showLastYear,
    onToggleLastYear,
    lastYearDisabledHintAr,
    titleAr,
    takeawayAr,
    xAxisTitleAr,
    yAxisTitleAr,
    peakPoint,
    eventMarkers,
    onSelectIndex,
    height = 320,
    mode = "dark",
    lang = "ar",
  } = props;

  const [hoverX, setHoverX] = useState<number | null>(null);

  const visibleSeries = useMemo<RasedChartSeries[]>(
    () =>
      series.filter(
        (s) => (s.key !== "lastYear" || showLastYear) && s.points.some((p) => p.value != null),
      ),
    [series, showLastYear],
  );

  const signature = useMemo(
    () =>
      JSON.stringify(
        visibleSeries.map((s) => ({ k: s.key, c: s.color, d: s.dash, p: s.points.map((p) => [p.x, p.value]) })),
      ),
    [visibleSeries],
  );

  const geom = useMemo(
    () => computeGeom(visibleSeries),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [signature],
  );

  const colors = resolveColors(mode);
  const peak = geom?.peak ?? null;
  const title = chartText(titleAr, lang);
  const takeaway = chartText(takeawayAr, lang);
  const xTitle = chartText(xAxisTitleAr, lang);
  const yTitle = chartText(yAxisTitleAr, lang);
  const lastYearLabel = chartText(AR.lastYear, lang);
  const peakLabel = chartText(peakPoint?.labelAr ?? AR.peak, lang);
  const eventsLabel = chartText(AR.events, lang);
  const noDataLabel = chartText(AR.noData, lang);

  // Fractions within the AREA box (0..1). Used for both SVG and HTML so they
  // map to the same pixel. `pct` for HTML inside the area; the SVG uses fx*VB.
  const fx = (x: number) => (geom ? (x - geom.xStart) / (geom.xEnd - geom.xStart) : 0);
  const fy = (v: number) => (geom ? 1 - v / geom.yEnd : 0);
  const px = (x: number) => `${(fx(x) * 100).toFixed(3)}%`;
  const py = (v: number) => `${(fy(v) * 100).toFixed(3)}%`;
  // For labels/titles in the gutters, mapped relative to the whole plot.
  const leftAt = (x: number) => `calc(${PAD_L}px + (100% - ${PAD_L + PAD_R}px) * ${fx(x)})`;
  const topAt = (v: number) => `calc(${PAD_T}px + (100% - ${PAD_T + PAD_B}px) * ${fy(v)})`;

  const drawList = useMemo(() => {
    const order: Record<string, number> = { lastYear: 0, expected: 1, actual: 2 };
    return [...visibleSeries].sort((a, b) => (order[a.key] ?? 1) - (order[b.key] ?? 1));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature]);

  // Legend order: actual, expected, last-year.
  const legend = useMemo(() => {
    const order: Record<string, number> = { actual: 0, expected: 1, lastYear: 2 };
    return [...visibleSeries].sort((a, b) => (order[a.key] ?? 1) - (order[b.key] ?? 1));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature]);

  // Static plot (lines + markers) — memoized so hover doesn't re-render it.
  const plot = useMemo(() => {
    if (!geom) return null;
    return (
      <>
        <svg className="rased-lc-svg" viewBox={`0 0 ${VB} ${VB}`} preserveAspectRatio="none" aria-hidden>
          {drawList.map((s) => (
            <path
              key={s.key}
              d={svgPath(s, fx, fy)}
              fill="none"
              stroke={s.color}
              strokeWidth={s.key === "lastYear" ? CHART_LINE.lastYearWidth : CHART_LINE.width}
              strokeDasharray={s.key === "expected" ? "7 5" : s.key === "lastYear" ? "1.5 5" : undefined}
              strokeLinecap="round"
              strokeLinejoin="round"
              vectorEffect="non-scaling-stroke"
            />
          ))}
        </svg>
        {drawList.map((s) =>
          s.points
            .filter((p) => p.value != null)
            .map((p) => (
              <span
                key={`${s.key}-${p.x}`}
                className="rased-lc-marker"
                style={{ left: px(p.x), top: py(p.value as number), background: s.color }}
              />
            )),
        )}
        {peak ? <span className="rased-lc-peak-marker" style={{ left: px(peak.x), top: py(peak.value) }} /> : null}
      </>
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature, mode]);

  const hovered = hoverX != null && geom ? buildHover(visibleSeries, hoverX) : null;
  const primary = hovered?.rows[0] ?? null; // crosshair-H + axis projections anchor on this

  // Top peak-event annotations, anchored to the visible curve at each event day.
  const eventAnchors =
    geom && eventMarkers?.length
      ? eventMarkers
          .map((e) => {
            const v = valueAtX(visibleSeries, e.x);
            return v == null ? null : { x: e.x, labelAr: e.labelAr, value: v };
          })
          .filter((e): e is { x: number; labelAr: string; value: number } => e != null)
      : [];
  const hoveredEvent = hovered ? eventMarkers?.find((e) => e.x === hovered.x)?.labelAr ?? null : null;

  return (
    <div
      className={`rased-lc rased-lc-${mode}`}
      dir={lang === "ar" ? "rtl" : "ltr"}
      style={{
        ["--rased-lc-axis" as string]: colors.axisText,
        ["--rased-lc-muted" as string]: colors.mutedText,
        ["--rased-lc-grid" as string]: colors.grid,
      }}
    >
      {title || takeaway || onToggleLastYear ? (
        <div className="rased-lc-head">
          <div className="rased-lc-head-text">
            {title ? <h3 className="rased-lc-title">{title}</h3> : null}
          </div>

          {onToggleLastYear ? (
            <button
              type="button"
              className={`rased-lc-year-btn ${showLastYear ? "is-on" : ""}`}
              onClick={onToggleLastYear}
              disabled={Boolean(lastYearDisabledHintAr)}
              title={lastYearDisabledHintAr || undefined}
              aria-pressed={showLastYear ? "true" : "false"}
            >
              <span className="rased-lc-year-swatch" style={{ background: CHART_PALETTE.lastYear }} aria-hidden />
              {lastYearLabel}
            </button>
          ) : null}
        </div>
      ) : null}

      {/* Legend (colors + Arabic names) + peak callout on one row. */}
      <div className="rased-lc-meta">
        <div className="rased-lc-legend">
          {legend.map((s) => (
            <span key={s.key} className="rased-lc-legend-item">
              <i className={`rased-lc-legend-mark ${s.key === "actual" ? "" : "is-dash"}`} style={{ background: s.color }} />
              {chartText(s.labelAr, lang)}
            </span>
          ))}
          {eventAnchors.length ? (
            <span className="rased-lc-legend-item">
              <i className="rased-lc-legend-event" aria-hidden />
              {eventsLabel}
            </span>
          ) : null}
        </div>
        <div className="rased-lc-callouts">
          {takeaway ? (
            <div className="rased-lc-total-chip">
              <span className="rased-lc-total-dot" aria-hidden />
              <strong>{takeaway}</strong>
            </div>
          ) : null}
          {peak ? (
            <div className="rased-lc-peak-chip">
              <span className="rased-lc-peak-dot" aria-hidden />
              <span className="rased-lc-peak-label">{peakLabel}</span>
              <span className="rased-lc-peak-x">{peak.xLabelAr}</span>
              <strong className="rased-lc-peak-val">{chartNum(Math.round(peak.value), lang)}</strong>
            </div>
          ) : null}
        </div>
      </div>

      {!geom ? (
        <div className="rased-lc-empty" style={{ height }}>{noDataLabel}</div>
      ) : (
        <div className="rased-lc-plot" style={{ height }} dir="ltr">
          {/* Y labels (left gutter) */}
          {geom.yTicks.map((v) => (
            <div key={`y${v}`} className="rased-lc-ylabel" style={{ top: topAt(v), width: PAD_L }}>
              {chartNum(v, lang)}
            </div>
          ))}
          {/* Y-axis projection of the hovered value */}
          {primary ? (
            <div className="rased-lc-axis-val rased-lc-yval" style={{ top: topAt(primary.value), width: PAD_L }}>
              {chartNum(Math.round(primary.value), lang)}
            </div>
          ) : null}

          {/* Plot area — everything in data coordinates, by percent of this box */}
          <div className="rased-lc-area" style={{ top: PAD_T, left: PAD_L, right: PAD_R, bottom: PAD_B }}>
            {geom.yTicks.map((v) => (
              <div key={`g${v}`} className="rased-lc-grid-line" style={{ top: py(v) }} />
            ))}

            {plot}

            {/* Top peak-event markers (distinct ring) — always visible. */}
            {eventAnchors.map((e) => (
              <span
                key={`ev${e.x}`}
                className="rased-lc-event-marker"
                style={{ left: px(e.x), top: py(e.value) }}
                title={e.labelAr}
              />
            ))}

            {hovered && primary ? (
              <>
                {/* "+" crosshair: vertical at x, horizontal at the primary value */}
                <div className="rased-lc-cross-v" style={{ left: px(hovered.x) }} />
                <div className="rased-lc-cross-h" style={{ top: py(primary.value) }} />
                {hovered.rows.map((r) => (
                  <span
                    key={`d${r.key}`}
                    className="rased-lc-dot"
                    style={{ left: px(hovered.x), top: py(r.value), background: r.color }}
                  />
                ))}
              </>
            ) : null}

            {/* Hover / click capture (fills the area) */}
            <div
              className="rased-lc-hit"
              style={{ cursor: onSelectIndex ? "pointer" : "crosshair" }}
              onPointerMove={(e) => {
                const rect = e.currentTarget.getBoundingClientRect();
                if (!rect.width) return;
                const frac = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
                const xVal = geom.xStart + frac * (geom.xEnd - geom.xStart);
                setHoverX(Math.max(geom.minX, Math.min(geom.maxX, Math.round(xVal))));
              }}
              onPointerLeave={() => setHoverX(null)}
              onClick={() => {
                if (onSelectIndex && hoverX != null) onSelectIndex(hoverX);
              }}
            />
          </div>

          {/* X labels (bottom gutter) */}
          {geom.xTicks.map((t) => (
            <div key={`x${t.x}`} className="rased-lc-xlabel" style={{ left: leftAt(t.x), bottom: PAD_B - 26 }}>
              {t.label}
            </div>
          ))}
          {/* X-axis projection of the hovered point */}
          {hovered ? (
            <div className="rased-lc-axis-val rased-lc-xval" style={{ left: leftAt(hovered.x), bottom: PAD_B - 26 }}>
              {chartText(hovered.labelAr, lang)}
            </div>
          ) : null}

          {/* Axis titles */}
          <div className="rased-lc-axis-title-y" style={{ bottom: PAD_B }}>
            <span>{yTitle}</span>
          </div>
          <div className="rased-lc-axis-title-x" style={{ left: PAD_L, right: PAD_R }}>
            {xTitle}
          </div>

          {/* Tooltip — every visible series at the hovered X */}
          {hovered ? (
            <div
              className={`rased-lc-tip ${fx(hovered.x) > 0.6 ? "is-flip" : ""}`}
              style={{ left: leftAt(hovered.x), top: PAD_T + 4 }}
              dir={lang === "ar" ? "rtl" : "ltr"}
            >
              <div className="rased-lc-tip-head">{chartText(hovered.labelAr, lang)}</div>
              {hovered.rows.map((r) => (
                <div key={`t${r.key}`} className="rased-lc-tip-row">
                  <span className="rased-lc-tip-swatch" style={{ background: r.color }} />
                  <span className="rased-lc-tip-name">{chartText(r.labelAr, lang)}</span>
                  <span className="rased-lc-tip-val">
                    {chartNum(Math.round(r.value), lang)} {chartText(r.unitAr, lang)}
                  </span>
                </div>
              ))}
              {hoveredEvent ? (
                <div className="rased-lc-tip-event">
                  <span className="rased-lc-event-dot-inline" aria-hidden />
                  {hoveredEvent}
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}

/* ── SVG path ─────────────────────────────────────────────────────────────── */
function svgPath(s: RasedChartSeries, fx: (x: number) => number, fy: (v: number) => number): string {
  const segs: string[][] = [];
  let cur: string[] = [];
  for (const p of s.points) {
    if (p.value == null) {
      if (cur.length) segs.push(cur);
      cur = [];
      continue;
    }
    cur.push(`${(fx(p.x) * VB).toFixed(2)},${(fy(p.value) * VB).toFixed(2)}`);
  }
  if (cur.length) segs.push(cur);
  return segs.filter((seg) => seg.length > 0).map((seg) => `M ${seg.join(" L ")}`).join(" ");
}

/** Value on the visible curve at x (actual → expected → last-year), for
 *  anchoring event markers to whichever line is drawn there. */
function valueAtX(visibleSeries: RasedChartSeries[], x: number): number | null {
  for (const key of ["actual", "expected", "lastYear"] as const) {
    const p = visibleSeries.find((s) => s.key === key)?.points.find((pt) => pt.x === x);
    if (p && p.value != null) return p.value;
  }
  for (const s of visibleSeries) {
    const p = s.points.find((pt) => pt.x === x);
    if (p && p.value != null) return p.value;
  }
  return null;
}

/* ── Geometry ─────────────────────────────────────────────────────────────── */
type DerivedPeak = { x: number; value: number; xLabelAr: string };
interface Geom {
  xStart: number;
  xEnd: number;
  yEnd: number;
  minX: number;
  maxX: number;
  xTicks: Array<{ x: number; label: string }>;
  yTicks: number[];
  peak: DerivedPeak | null;
}

function computeGeom(visibleSeries: RasedChartSeries[]): Geom | null {
  if (!visibleSeries.length) return null;
  const ref =
    [...visibleSeries].sort(
      (a, b) =>
        b.points.filter((p) => p.value != null).length - a.points.filter((p) => p.value != null).length,
    )[0] ?? visibleSeries[0];
  if (!ref.points.length) return null;

  const xsArr = ref.points.map((p) => p.x);
  const minX = Math.min(...xsArr);
  const maxX = Math.max(...xsArr);

  const yMax = Math.max(1, ...visibleSeries.flatMap((s) => s.points.map((p) => p.value ?? 0)));
  const { yEnd, ticks: yTicks } = computeYAxis(yMax);

  return {
    xStart: minX - 0.5,
    xEnd: maxX + 0.5,
    yEnd,
    minX,
    maxX,
    xTicks: decimateTicks(ref.points),
    yTicks,
    peak: derivePeak(visibleSeries),
  };
}

function decimateTicks(points: RasedChartSeries["points"]): Array<{ x: number; label: string }> {
  const n = points.length;
  const pick = (p: RasedChartSeries["points"][number]) => ({ x: p.x, label: p.labelAr });
  if (n <= 8) return points.map(pick);
  const step = Math.ceil(n / 7);
  const out: Array<{ x: number; label: string }> = [];
  for (let i = 0; i < n; i += step) out.push(pick(points[i]));
  const last = points[n - 1];
  if (out[out.length - 1].x !== last.x) out.push(pick(last));
  return out;
}

function computeYAxis(yMax: number): { yEnd: number; ticks: number[] } {
  const max = Math.max(1, yMax);
  const step = niceNum(max / 4, true);
  let niceMax = Math.ceil((max * 1.02) / step) * step;
  if (niceMax <= max) niceMax += step;
  const ticks: number[] = [];
  for (let v = 0; v <= niceMax + 1e-9; v += step) ticks.push(Math.round(v));
  return { yEnd: niceMax, ticks };
}

function niceNum(range: number, round: boolean): number {
  const exp = Math.floor(Math.log10(range));
  const frac = range / 10 ** exp;
  let nf: number;
  if (round) nf = frac < 1.5 ? 1 : frac < 3 ? 2 : frac < 7 ? 5 : 10;
  else nf = frac <= 1 ? 1 : frac <= 2 ? 2 : frac <= 5 ? 5 : 10;
  return nf * 10 ** exp;
}

function derivePeak(visibleSeries: RasedChartSeries[]): DerivedPeak | null {
  const primary =
    visibleSeries.find((s) => s.key === "actual") ??
    visibleSeries.find((s) => s.key === "expected") ??
    visibleSeries[0];
  if (!primary) return null;
  let best: DerivedPeak | null = null;
  for (const p of primary.points) {
    if (p.value == null) continue;
    if (!best || p.value > best.value) best = { x: p.x, value: p.value, xLabelAr: p.labelAr };
  }
  return best;
}

/* ── Hover model ──────────────────────────────────────────────────────────── */
interface HoverRow { key: string; labelAr: string; color: string; value: number; unitAr: string }
interface Hover { x: number; labelAr: string; rows: HoverRow[] }

function buildHover(visibleSeries: RasedChartSeries[], x: number): Hover | null {
  let labelAr = "";
  const rows: HoverRow[] = [];
  const order: Record<string, number> = { actual: 0, expected: 1, lastYear: 2 };
  const sorted = [...visibleSeries].sort((a, b) => (order[a.key] ?? 1) - (order[b.key] ?? 1));
  for (const s of sorted) {
    const point = s.points.find((p) => p.x === x);
    if (!point || point.value == null) continue;
    if (!labelAr) labelAr = point.hoverLabelAr ?? point.labelAr;
    rows.push({ key: s.key, labelAr: s.labelAr, color: s.color, value: point.value, unitAr: point.unitAr });
  }
  if (!rows.length) return null;
  return { x, labelAr, rows };
}
