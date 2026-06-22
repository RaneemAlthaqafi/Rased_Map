"use client";

import { useMemo, useState } from "react";
import type { RasedLightningChartProps, RasedChartSeries } from "./chartTypes";
import { AR } from "./chartTypes";
import { resolveColors, CHART_PALETTE, CHART_LINE } from "./chartTheme";
import { chartNum } from "./chartFormat";

/**
 * The one Rased chart. Drives Today (hourly), Week, Month and the day-details
 * left rail so they never drift visually.
 *
 * Rendered as SVG lines + HTML chrome, NOT LightningChart's WebGL canvas.
 * Reasons learned the hard way: lcjs draws canvas text with no Arabic shaping /
 * bidi (labels came out reversed and disjoint), its plot area can't be aligned
 * pixel-perfectly to an HTML overlay (hover dots missed the line points), and it
 * stamps a trial watermark. For a ≤30-point operational chart none of lcjs's
 * WebGL value applies. Here the lines, point markers, peak, crosshair, dots,
 * gridlines, axis labels and tooltip ALL use one coordinate system (the same
 * `fx`/`fy` over a gutter-inset plot box), so everything lines up exactly and
 * the browser shapes every Arabic label correctly.
 */

// Plot gutters (px). The SVG plot box and the HTML overlay share these, so the
// lines, markers, labels and crosshair all map to the same pixels.
const PAD_L = 58;
const PAD_R = 16;
const PAD_T = 12;
const PAD_B = 46;

// SVG user-space size (arbitrary; preserveAspectRatio="none" stretches it to the
// plot box). Strokes use non-scaling-stroke so they stay crisp + uniform.
const VB = 1000;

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
    onSelectIndex,
    height = 320,
    mode = "dark",
    lang = "ar",
  } = props;

  const [hoverX, setHoverX] = useState<number | null>(null);

  // Drawn series: drop last-year when toggled off, drop empty series.
  const visibleSeries = useMemo<RasedChartSeries[]>(
    () =>
      series.filter(
        (s) =>
          (s.key !== "lastYear" || showLastYear) &&
          s.points.some((p) => p.value != null),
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

  // Fractions (0..1 within the plot box) → shared by SVG + HTML.
  const fx = (x: number) => (geom ? (x - geom.xStart) / (geom.xEnd - geom.xStart) : 0);
  const fy = (v: number) => (geom ? 1 - v / geom.yEnd : 0);
  const leftAt = (x: number) => `calc(${PAD_L}px + (100% - ${PAD_L + PAD_R}px) * ${fx(x)})`;
  const topAt = (v: number) => `calc(${PAD_T}px + (100% - ${PAD_T + PAD_B}px) * ${fy(v)})`;

  // Back-to-front: last-year, expected, then actual on top.
  const drawList = useMemo(() => {
    const order: Record<string, number> = { lastYear: 0, expected: 1, actual: 2 };
    return [...visibleSeries].sort((a, b) => (order[a.key] ?? 1) - (order[b.key] ?? 1));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature]);

  // Static plot (lines + point markers). Memoized so hover doesn't re-render it.
  const plot = useMemo(() => {
    if (!geom) return null;
    return (
      <>
        <svg
          className="rased-lc-svg"
          viewBox={`0 0 ${VB} ${VB}`}
          preserveAspectRatio="none"
          style={{ top: PAD_T, left: PAD_L, right: PAD_R, bottom: PAD_B }}
          aria-hidden
        >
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
        {/* Point markers (HTML → perfect circles, same coords as the lines). */}
        {drawList.map((s) =>
          s.points
            .filter((p) => p.value != null)
            .map((p) => (
              <span
                key={`${s.key}-${p.x}`}
                className="rased-lc-marker"
                style={{ left: leftAt(p.x), top: topAt(p.value as number), background: s.color }}
              />
            )),
        )}
        {peak ? (
          <span className="rased-lc-peak-marker" style={{ left: leftAt(peak.x), top: topAt(peak.value) }} />
        ) : null}
      </>
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature, mode]);

  const hovered = hoverX != null && geom ? buildHover(visibleSeries, hoverX) : null;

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
      {titleAr || takeawayAr || onToggleLastYear ? (
        <div className="rased-lc-head">
          <div className="rased-lc-head-text">
            {titleAr ? <h3 className="rased-lc-title">{titleAr}</h3> : null}
            {takeawayAr ? <p className="rased-lc-takeaway">{takeawayAr}</p> : null}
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
              {AR.lastYear}
            </button>
          ) : null}
        </div>
      ) : null}

      {peak ? (
        <div className="rased-lc-peak-chip">
          <span className="rased-lc-peak-dot" aria-hidden />
          <span className="rased-lc-peak-label">{peakPoint?.labelAr ?? AR.peak}</span>
          <span className="rased-lc-peak-x">{peak.xLabelAr}</span>
          <strong className="rased-lc-peak-val">{chartNum(Math.round(peak.value), lang)}</strong>
        </div>
      ) : null}

      {!geom ? (
        <div className="rased-lc-empty" style={{ height }}>{AR.noData}</div>
      ) : (
        // dir=ltr: data is plotted left→right; physical positioning avoids RTL
        // mirroring the points off the lines.
        <div className="rased-lc-plot" style={{ height }} dir="ltr">
          {/* Gridlines + Y labels */}
          {geom.yTicks.map((v) => (
            <div key={`g${v}`} className="rased-lc-grid-line" style={{ top: topAt(v), left: PAD_L, right: PAD_R }} />
          ))}
          {geom.yTicks.map((v) => (
            <div key={`y${v}`} className="rased-lc-ylabel" style={{ top: topAt(v), width: PAD_L }}>
              {chartNum(v, lang)}
            </div>
          ))}

          {/* Lines + markers (memoized) */}
          {plot}

          {/* X labels */}
          {geom.xTicks.map((t) => (
            <div key={`x${t.x}`} className="rased-lc-xlabel" style={{ left: leftAt(t.x), bottom: PAD_B - 24 }}>
              {t.label}
            </div>
          ))}

          {/* Axis titles */}
          <div className="rased-lc-axis-title-y" style={{ bottom: PAD_B }}>
            <span>{yAxisTitleAr}</span>
          </div>
          <div className="rased-lc-axis-title-x" style={{ left: PAD_L, right: PAD_R }}>
            {xAxisTitleAr}
          </div>

          {/* Crosshair + per-series dots on hover */}
          {hovered ? (
            <>
              <div className="rased-lc-crosshair" style={{ left: leftAt(hovered.x), top: PAD_T, bottom: PAD_B }} />
              {hovered.rows.map((r) => (
                <span
                  key={`d${r.key}`}
                  className="rased-lc-dot"
                  style={{ left: leftAt(hovered.x), top: topAt(r.value), background: r.color }}
                />
              ))}
            </>
          ) : null}

          {/* Hover/click capture */}
          <div
            className="rased-lc-hit"
            style={{ top: PAD_T, left: PAD_L, right: PAD_R, bottom: PAD_B, cursor: onSelectIndex ? "pointer" : "crosshair" }}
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

          {/* Tooltip — every visible series at the hovered X (spec §11). */}
          {hovered ? (
            <div
              className={`rased-lc-tip ${fx(hovered.x) > 0.6 ? "is-flip" : ""}`}
              style={{ left: leftAt(hovered.x), top: PAD_T + 6 }}
              dir={lang === "ar" ? "rtl" : "ltr"}
            >
              <div className="rased-lc-tip-head">{hovered.labelAr}</div>
              {hovered.rows.map((r) => (
                <div key={`t${r.key}`} className="rased-lc-tip-row">
                  <span className="rased-lc-tip-swatch" style={{ background: r.color }} />
                  <span className="rased-lc-tip-name">{r.labelAr}</span>
                  <span className="rased-lc-tip-val">
                    {chartNum(Math.round(r.value), lang)} {r.unitAr}
                  </span>
                </div>
              ))}
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}

/* ── SVG path ─────────────────────────────────────────────────────────────── */
function svgPath(
  s: RasedChartSeries,
  fx: (x: number) => number,
  fy: (v: number) => number,
): string {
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
  return segs
    .filter((seg) => seg.length > 0)
    .map((seg) => `M ${seg.join(" L ")}`)
    .join(" ");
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
        b.points.filter((p) => p.value != null).length -
        a.points.filter((p) => p.value != null).length,
    )[0] ?? visibleSeries[0];
  if (!ref.points.length) return null;

  const xsArr = ref.points.map((p) => p.x);
  const minX = Math.min(...xsArr);
  const maxX = Math.max(...xsArr);
  const xStart = minX - 0.5;
  const xEnd = maxX + 0.5;

  const yMax = Math.max(1, ...visibleSeries.flatMap((s) => s.points.map((p) => p.value ?? 0)));
  const { yEnd, ticks: yTicks } = computeYAxis(yMax);

  return {
    xStart,
    xEnd,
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
    if (!labelAr) labelAr = point.labelAr;
    rows.push({ key: s.key, labelAr: s.labelAr, color: s.color, value: point.value, unitAr: point.unitAr });
  }
  if (!rows.length) return null;
  return { x, labelAr, rows };
}
