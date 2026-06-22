"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { RasedLightningChartProps, RasedChartSeries } from "./chartTypes";
import { AR } from "./chartTypes";
import { resolveColors, CHART_PALETTE, CHART_LINE } from "./chartTheme";
import { chartNum } from "./chartFormat";
import { ChartFallback } from "./ChartFallback";

/**
 * The one Rased chart. Drives Today (hourly), Week, Month and the day-details
 * left rail so they never drift visually.
 *
 * Why lcjs only draws the lines: LightningChart renders text onto a WebGL
 * canvas with its own glyph layout that does NOT apply Arabic shaping or bidi —
 * Arabic comes out as isolated, reversed letters ("عدد" → "ددع"). So lcjs draws
 * ONLY the data (lines, points, peak) with its axes collapsed to zero, and every
 * piece of Arabic (axis titles, X labels, tooltip) is an HTML overlay the
 * browser shapes correctly. The overlay aligns to the canvas via shared gutter
 * constants (the canvas is inset by exactly these gutters, lcjs has 0 padding /
 * 0 axis thickness, so data→pixel mapping matches on both sides).
 *
 * lcjs is loaded with a dynamic `import()` inside `useEffect` so it never runs
 * during SSR / `next build` and is code-split out. Disposed on unmount, rebuilt
 * when the data changes. If lcjs can't init (no WebGL / load error) we render a
 * readable static `<ChartFallback>` instead of crashing.
 */

// Plot gutters (px). Shared by the lcjs canvas inset AND the HTML overlay so the
// drawn lines line up exactly with the axis labels / crosshair / tooltip.
const PAD_L = 58;
const PAD_R = 16;
const PAD_T = 12;
const PAD_B = 46;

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

  const containerRef = useRef<HTMLDivElement | null>(null);
  const [failed, setFailed] = useState(false);
  const [hoverX, setHoverX] = useState<number | null>(null);

  // The series actually drawn: drop last-year when toggled off, drop series
  // with no real points.
  const visibleSeries = useMemo<RasedChartSeries[]>(
    () =>
      series.filter(
        (s) =>
          (s.key !== "lastYear" || showLastYear) &&
          s.points.some((p) => p.value != null),
      ),
    [series, showLastYear],
  );

  // Stable signature → recompute geometry / rebuild the chart only when
  // something visible changes (not on every render or hover).
  const signature = useMemo(
    () =>
      JSON.stringify({
        mode,
        s: visibleSeries.map((s) => ({
          k: s.key,
          c: s.color,
          d: s.dash,
          p: s.points.map((p) => [p.x, p.value]),
        })),
      }),
    [mode, visibleSeries],
  );

  const geom = useMemo(
    () => computeGeom(visibleSeries),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [signature],
  );

  useEffect(() => {
    const el = containerRef.current;
    if (!el || !geom) return;

    let disposed = false;
    let chart: { dispose: () => unknown } | null = null;

    (async () => {
      try {
        const lc = await import("@lightningchart/lcjs");
        // lcjs measures the container once at init and renders blank if it
        // reads 0×0. Wait (up to a few frames) until the container actually
        // has a size before creating the chart.
        for (let i = 0; i < 10; i++) {
          const c = containerRef.current;
          if (disposed) return;
          if (c && c.clientWidth > 0 && c.clientHeight > 0) break;
          await new Promise<void>((r) => requestAnimationFrame(() => r()));
        }
        if (disposed || !containerRef.current) return;
        chart = buildChart(lc, containerRef.current, mode, visibleSeries, geom);
      } catch {
        if (!disposed) setFailed(true);
      }
    })();

    return () => {
      disposed = true;
      if (chart) {
        try {
          chart.dispose();
        } catch {
          /* already gone */
        }
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [geom, mode]);

  if (failed) {
    return <ChartFallback {...props} />;
  }

  const colors = resolveColors(mode);
  const peak = geom?.peak ?? null;

  // Fraction helpers (0..1 within the plot box). Shared with the lcjs interval.
  const fx = (x: number) => (geom ? (x - geom.xStart) / (geom.xEnd - geom.xStart) : 0);
  const fy = (v: number) => (geom ? 1 - v / geom.yEnd : 0);
  // CSS position inside the gutter-inset plot box.
  const leftAt = (x: number) => `calc(${PAD_L}px + (100% - ${PAD_L + PAD_R}px) * ${fx(x)})`;
  const topAt = (v: number) => `calc(${PAD_T}px + (100% - ${PAD_T + PAD_B}px) * ${fy(v)})`;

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
              <span
                className="rased-lc-year-swatch"
                style={{ background: CHART_PALETTE.lastYear }}
                aria-hidden
              />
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
        // dir=ltr: the canvas is drawn left→right (time rightward); positioning
        // overlay elements physically avoids RTL mirroring them off the data.
        <div className="rased-lc-plot" style={{ height }} dir="ltr">
          {/* lcjs canvas — a normal-flow block with an explicit pixel height so
              lcjs reads a non-zero size at init (an absolutely-positioned
              container can measure as zero and never recover). lcjs padding (=
              the gutters) keeps the drawn series inside the overlay's box. */}
          <div
            ref={containerRef}
            className="rased-lc-canvas-layer"
            style={{ height }}
            role="img"
            aria-label={titleAr}
          />

          {/* HTML chrome — all Arabic lives here so the browser shapes it. */}
          <div className="rased-lc-overlay" aria-hidden>
            {/* Horizontal gridlines + Y labels */}
            {geom.yTicks.map((v) => (
              <div key={`g${v}`} className="rased-lc-grid-line" style={{ top: topAt(v), left: PAD_L, right: PAD_R }} />
            ))}
            {geom.yTicks.map((v) => (
              <div key={`y${v}`} className="rased-lc-ylabel" style={{ top: topAt(v), width: PAD_L }}>
                {chartNum(v, lang)}
              </div>
            ))}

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
          </div>

          {/* Hover/click capture — sits over the canvas so lcjs gets no events
              (no accidental zoom) and we own the tooltip + drill-down. */}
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
  // Reference series = longest non-null run → owns the X labels.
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

  const yMax = Math.max(
    1,
    ...visibleSeries.flatMap((s) => s.points.map((p) => p.value ?? 0)),
  );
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

/** ≤ ~8 evenly-spaced X labels so they never overlap. */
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

/** Nice rounded Y axis: 0 → niceMax with even steps, small headroom over the data. */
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
  // Display order: actual, expected, last-year.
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

/* ── lcjs construction — lines / points / peak only (no canvas text) ───────── */
// lcjs style records are deeply generic; chaining mutators blows tsc's heap, so
// the few styling calls are loosely typed (runtime identical).
type LcAny = any; // eslint-disable-line @typescript-eslint/no-explicit-any

function buildChart(
  lc: typeof import("@lightningchart/lcjs"),
  container: HTMLDivElement,
  mode: "dark" | "light",
  visibleSeries: RasedChartSeries[],
  geom: Geom,
): { dispose: () => unknown } {
  const {
    lightningChart,
    Themes,
    PointShape,
    SolidLine,
    DashedLine,
    SolidFill,
    ColorHEX,
    emptyLine,
    emptyFill,
    AxisTickStrategies,
    StipplePatterns,
  } = lc;

  // License from env (NEXT_PUBLIC_* inlined at build); trial/deployment keys
  // also need licenseInformation. No key → community license.
  const license = process.env.NEXT_PUBLIC_LCJS_LICENSE;
  const engine = lightningChart(
    license
      ? {
          license,
          licenseInformation: {
            appTitle: process.env.NEXT_PUBLIC_LCJS_APP_TITLE || "LightningChart JS Trial",
            company: process.env.NEXT_PUBLIC_LCJS_COMPANY || "LightningChart Ltd.",
          },
        }
      : {},
  );
  const chart = engine.ChartXY({
    container,
    theme: mode === "light" ? Themes.light : Themes.darkGold,
  });

  // Strip all chrome — the HTML overlay owns axes/labels/tooltip. Transparent
  // so the app theme shows through. The canvas fills the plot; lcjs padding ==
  // the overlay gutters, so the series area lands exactly on the gutter box the
  // overlay maps data into (axes have 0 thickness, so plot = canvas - padding).
  chart.setTitle("");
  chart.setTitleFillStyle(emptyFill);
  chart.setBackgroundFillStyle(emptyFill);
  chart.setSeriesBackgroundFillStyle(emptyFill);
  chart.setPadding({ left: PAD_L, right: PAD_R, top: PAD_T, bottom: PAD_B });
  chart.setCursorMode(undefined);

  const axisX = chart.getDefaultAxisX();
  const axisY = chart.getDefaultAxisY();
  // Hide the lcjs axis chrome (the HTML overlay provides labels). Empty ticks +
  // emptyLine stroke self-collapse the axis to ~0 thickness, so the series area
  // still ≈ canvas − padding. NOTE: do NOT setThickness(0) — collapsing an axis
  // to zero thickness also stops its series from drawing.
  for (const ax of [axisX, axisY]) {
    ax.setTickStrategy(AxisTickStrategies.Empty);
    ax.setStrokeStyle(emptyLine);
    (ax as LcAny).setTitle("");
  }
  axisX.setInterval({ start: geom.xStart, end: geom.xEnd, stopAxisAfter: false });
  axisY.setInterval({ start: 0, end: geom.yEnd, stopAxisAfter: false });

  // Back-to-front: last-year, then expected, then actual on top.
  const order: Record<string, number> = { lastYear: 0, expected: 1, actual: 2 };
  const drawList = [...visibleSeries].sort((a, b) => (order[a.key] ?? 1) - (order[b.key] ?? 1));
  for (const s of drawList) {
    const color = ColorHEX(s.color);
    const fill = new SolidFill({ color });
    const lineStyle =
      s.key === "lastYear"
        ? new DashedLine({ thickness: CHART_LINE.lastYearWidth, fillStyle: fill, pattern: StipplePatterns.Dotted })
        : s.dash
          ? new DashedLine({ thickness: CHART_LINE.width, fillStyle: fill, pattern: StipplePatterns.Dashed })
          : new SolidLine({ thickness: CHART_LINE.width, fillStyle: fill });

    const ls = chart
      .addPointLineSeries()
      .setName(s.labelAr)
      .setPointShape(PointShape.Circle)
      .setStrokeStyle(lineStyle)
      .setPointFillStyle(fill)
      .setPointSize(CHART_LINE.pointSize);

    const px: number[] = [];
    const py: number[] = [];
    for (const p of s.points) {
      if (p.value == null) continue;
      px.push(p.x);
      py.push(p.value);
    }
    ls.appendSamples({ x: px, y: py });
  }

  // Peak marker — emphasised point, excluded from any solve.
  if (geom.peak) {
    chart
      .addPointLineSeries()
      .setStrokeStyle(emptyLine)
      .setPointShape(PointShape.Circle)
      .setPointFillStyle(new SolidFill({ color: ColorHEX(CHART_PALETTE.peak) }))
      .setPointSize(13)
      .setCursorEnabled(false)
      .appendSamples({ x: [geom.peak.x], y: [geom.peak.value] });
  }

  return { dispose: () => chart.dispose() };
}
