"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { RasedLightningChartProps, RasedChartSeries } from "./chartTypes";
import { AR } from "./chartTypes";
import { resolveColors, CHART_PALETTE, CHART_LINE, CHART_FONTS } from "./chartTheme";
import { chartNum } from "./chartFormat";
import { ChartFallback } from "./ChartFallback";

/**
 * The one Rased chart. Drives Today (hourly), Week, Month and the day-details
 * left rail so they never drift visually.
 *
 * LightningChart JS is loaded with a dynamic `import()` inside `useEffect`, so
 * it never runs during SSR / `next build` and is code-split out of the main
 * bundle. The chart is disposed on unmount and rebuilt when the data changes.
 * If lcjs can't initialize (no WebGL, load error), we render a readable static
 * `<ChartFallback>` instead of crashing the dashboard.
 */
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
    height = 320,
    mode = "dark",
    lang = "ar",
  } = props;

  const containerRef = useRef<HTMLDivElement | null>(null);
  const [failed, setFailed] = useState(false);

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

  // Peak derived from the primary visible series (actual preferred, then
  // expected). Used for the on-canvas marker and the HTML callout chip.
  const peak = useMemo(() => derivePeak(visibleSeries), [visibleSeries]);

  // Stable signature → rebuild the chart only when something visible changes.
  const signature = useMemo(
    () =>
      JSON.stringify({
        mode,
        lang,
        xAxisTitleAr,
        yAxisTitleAr,
        s: visibleSeries.map((s) => ({
          k: s.key,
          l: s.labelAr,
          c: s.color,
          d: s.dash,
          p: s.points.map((p) => [p.x, p.value, p.labelAr, p.unitAr]),
        })),
      }),
    [mode, lang, xAxisTitleAr, yAxisTitleAr, visibleSeries],
  );

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    if (!visibleSeries.length) return;

    let disposed = false;
    let chart: { dispose: () => unknown } | null = null;

    (async () => {
      try {
        // The Arabic UI font (Thmanyah, next/font display:swap) loads async.
        // lcjs draws labels to a canvas that does NOT inherit CSS fonts and
        // paints once on init — if the web font isn't ready yet, Arabic falls
        // back to a font that may lack/shape glyphs poorly. Wait for fonts so
        // the canvas uses the real Arabic font.
        const lc = await import("@lightningchart/lcjs");
        try {
          if (typeof document !== "undefined" && document.fonts?.ready) {
            await document.fonts.ready;
          }
        } catch {
          /* fonts API unavailable — proceed with whatever is loaded */
        }
        if (disposed || !containerRef.current) return;
        chart = buildChart(lc, containerRef.current, props, visibleSeries, peak);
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
    // Rebuild whenever the visible model changes (signature) — deliberately not
    // depending on `props` identity, which changes every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature]);

  const hasData = visibleSeries.length > 0;

  if (failed) {
    return <ChartFallback {...props} />;
  }

  const colors = resolveColors(mode);

  return (
    <div
      className={`rased-lc rased-lc-${mode}`}
      dir={lang === "ar" ? "rtl" : "ltr"}
      style={{ ["--rased-lc-axis" as string]: colors.axisText }}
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
            aria-pressed={showLastYear}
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

      <div
        ref={containerRef}
        className="rased-lc-canvas"
        style={{ height }}
        role="img"
        aria-label={titleAr}
      />

      {!hasData ? <div className="rased-lc-empty">{AR.noData}</div> : null}
    </div>
  );
}

/* ── Peak detection ───────────────────────────────────────────────────────── */
type DerivedPeak = { x: number; value: number; xLabelAr: string };

function derivePeak(visibleSeries: RasedChartSeries[]): DerivedPeak | null {
  const primary =
    visibleSeries.find((s) => s.key === "actual") ??
    visibleSeries.find((s) => s.key === "expected") ??
    visibleSeries[0];
  if (!primary) return null;
  let best: DerivedPeak | null = null;
  for (const p of primary.points) {
    if (p.value == null) continue;
    if (!best || p.value > best.value) {
      best = { x: p.x, value: p.value, xLabelAr: p.labelAr };
    }
  }
  return best;
}

// lcjs's style records are extremely deeply generic — letting tsc infer the
// chained style-mutator calls blows the type-checker's heap. These aliases keep
// the styling calls loosely typed (runtime is identical); core data calls stay
// fully typed.
type LcAny = any; // eslint-disable-line @typescript-eslint/no-explicit-any
type LcMut = any; // eslint-disable-line @typescript-eslint/no-explicit-any

/* ── lcjs chart construction (runs only client-side, after dynamic import) ──── */
function buildChart(
  lc: typeof import("@lightningchart/lcjs"),
  container: HTMLDivElement,
  props: RasedLightningChartProps,
  visibleSeries: RasedChartSeries[],
  peak: DerivedPeak | null,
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

  const mode = props.mode ?? "dark";
  const lang = props.lang ?? "ar";
  const colors = resolveColors(mode);
  // License is read from env (NEXT_PUBLIC_* is inlined at build time). A trial /
  // deployment key also requires licenseInformation (appTitle + company) to
  // validate; without a key lcjs falls back to the community license.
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

  // lcjs draws labels onto a canvas that does NOT inherit CSS fonts. Pull the
  // page's resolved (Arabic) font off the container and force it onto every
  // text element so Arabic shapes correctly instead of falling back.
  const fontFamily =
    (typeof getComputedStyle !== "undefined" && getComputedStyle(container).fontFamily) ||
    '"Segoe UI", Tahoma, Arial, sans-serif';

  const solid = (hexA: string) => new SolidFill({ color: ColorHEX(hexA) });
  const axisTextFill = solid(colors.axisText);
  const axisLineStroke = new SolidLine({ thickness: 1, fillStyle: solid(toHexA(colors.axisText, 0.28)) });
  const gridStroke = new SolidLine({ thickness: 1, fillStyle: solid(toHexA(colors.axisText, 0.1)) });

  // Title is rendered in HTML above the canvas; keep the canvas clean and let
  // the dark app theme show through (transparent background, not darkGold's).
  chart.setTitle("");
  chart.setTitleFillStyle(emptyFill);
  chart.setBackgroundFillStyle(emptyFill);
  chart.setSeriesBackgroundFillStyle(emptyFill);
  chart.setPadding({ left: 8, right: 18, top: 8, bottom: 6 });
  chart.setCursorMode("show-all");

  const axisX = chart.getDefaultAxisX();
  const axisY = chart.getDefaultAxisY();

  axisX.setStrokeStyle(axisLineStroke);
  axisY.setStrokeStyle(emptyLine);
  axisX.setTitle(props.xAxisTitleAr);
  axisY.setTitle(props.yAxisTitleAr);

  // lcjs style records are deeply generic; chaining many style mutators makes
  // tsc do pathological inference (heap blow-up). These callbacks are typed
  // loosely on purpose — runtime is unaffected. Keep this isolated to styling.
  const font = (f: LcMut, size: number, weight?: number) => {
    const out = f.setFamily(fontFamily).setSize(size);
    return weight ? out.setWeight(weight) : out;
  };
  for (const ax of [axisX, axisY]) {
    (ax as LcAny).setTitleFont((f: LcMut) => font(f, CHART_FONTS.axisTitle, 600));
    (ax as LcAny).setTitleFillStyle(solid(colors.mutedText));
  }
  const styleTicks = (ticks: LcMut, gridForY: boolean): LcMut =>
    ticks
      .setMinorTickStyle((m: LcMut) => m.setLabelFillStyle(emptyFill).setTickStyle(emptyLine).setGridStrokeStyle(emptyLine))
      .setMajorTickStyle((m: LcMut) =>
        m
          .setLabelFont((f: LcMut) => font(f, CHART_FONTS.axisTick))
          .setLabelFillStyle(axisTextFill)
          .setTickStyle(gridForY ? emptyLine : axisLineStroke)
          .setGridStrokeStyle(gridForY ? gridStroke : emptyLine),
      );

  // X label lookup from the reference series (longest non-null run).
  const ref =
    [...visibleSeries].sort(
      (a, b) =>
        b.points.filter((p) => p.value != null).length -
        a.points.filter((p) => p.value != null).length,
    )[0] ?? visibleSeries[0];
  const xLabels = new Map<number, string>();
  ref.points.forEach((p) => xLabels.set(p.x, p.labelAr));
  const xsArr = ref.points.map((p) => p.x);
  const minX = Math.min(...xsArr);
  const maxX = Math.max(...xsArr);

  // X axis: Numeric strategy auto-decimates labels (no overlap); the formatter
  // maps each integer index to its Arabic label. No vertical gridlines.
  axisX.setInterval({ start: minX - 0.4, end: maxX + 0.4, stopAxisAfter: false });
  axisX.setTickStrategy(AxisTickStrategies.Numeric, (ticks) =>
    styleTicks(ticks as LcMut, false).setFormattingFunction((v: number) => {
      const i = Math.round(v);
      return Math.abs(v - i) < 1e-6 ? (xLabels.get(i) ?? "") : "";
    }),
  );

  // Y axis: grouped Latin numbers, 0-based, faint horizontal gridlines.
  const yMax = Math.max(
    1,
    ...visibleSeries.flatMap((s) => s.points.map((p) => p.value ?? 0)),
  );
  axisY.setInterval({ start: 0, end: yMax * 1.12, stopAxisAfter: false });
  axisY.setTickStrategy(AxisTickStrategies.Numeric, (ticks) =>
    styleTicks(ticks as LcMut, true).setFormattingFunction((v: number) => chartNum(v, lang)),
  );

  // Series, drawn back-to-front: last-year first (sits behind), then expected,
  // then actual so the current curve is always on top.
  const order: Record<string, number> = { lastYear: 0, expected: 1, actual: 2 };
  const drawList = [...visibleSeries].sort(
    (a, b) => (order[a.key] ?? 1) - (order[b.key] ?? 1),
  );
  const seriesMeta: Array<{ series: unknown; unit: string }> = [];

  for (const s of drawList) {
    const color = ColorHEX(s.color);
    const fill = new SolidFill({ color });
    const lineStyle =
      s.key === "lastYear"
        ? new DashedLine({ thickness: CHART_LINE.lastYearWidth, fillStyle: fill, pattern: StipplePatterns.Dotted })
        : s.dash
          ? new DashedLine({ thickness: CHART_LINE.width, fillStyle: fill, pattern: StipplePatterns.Dashed })
          : new SolidLine({ thickness: CHART_LINE.width, fillStyle: fill });

    const lineSeries = chart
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
    lineSeries.appendSamples({ x: px, y: py });

    const unit = s.points.find((p) => p.unitAr)?.unitAr ?? "";
    seriesMeta.push({ series: lineSeries, unit });
  }

  // On-canvas peak marker (decorative — excluded from the cursor so it never
  // adds a phantom row to the tooltip).
  if (peak) {
    chart
      .addPointLineSeries()
      .setStrokeStyle(emptyLine)
      .setPointShape(PointShape.Circle)
      .setPointFillStyle(new SolidFill({ color: ColorHEX(CHART_PALETTE.peak) }))
      .setPointSize(13)
      .setCursorEnabled(false)
      .appendSamples({ x: [peak.x], y: [peak.value] });
  }

  // Track the index the cursor last resolved to so a click can drill into it
  // (mouse always moves before clicking, so this is accurate at click time).
  let lastIndex: number | null = peak ? peak.x : null;

  // Arabic font on the tooltip text so the result table shapes correctly.
  (chart as LcAny).setCursor((cursor: LcMut) =>
    cursor.setResultTable((table: LcMut) =>
      table.setTextFont((f: LcMut) => f.setFamily(fontFamily).setSize(CHART_FONTS.tooltip)),
    ),
  );

  // One tooltip listing every visible series at the hovered X (spec §11).
  chart.setCursorFormatting((_chart, hit, hits) => {
    const list = (hits && hits.length ? hits : [hit]).filter(Boolean);
    if (!list.length) return undefined;
    const xi = Math.round(list[0].x);
    lastIndex = xi;
    const header = xLabels.get(xi) ?? "";
    const rows: Array<Array<unknown>> = [[{ text: header, font: { weight: "bold", size: 14 } }]];
    for (const h of list) {
      const meta = seriesMeta.find((m) => m.series === h.series);
      const unit = meta?.unit ?? "";
      rows.push([
        h.series,
        { text: `${chartNum(Math.round(h.y), lang)} ${unit}`.trim() },
      ]);
    }
    return rows as LcAny;
  });

  // Drill-down: clicking the plot opens the point nearest the cursor.
  const onSelectIndex = props.onSelectIndex;
  let onClick: ((e: MouseEvent) => void) | null = null;
  if (onSelectIndex) {
    container.style.cursor = "pointer";
    onClick = () => {
      if (lastIndex != null) onSelectIndex(lastIndex);
    };
    container.addEventListener("click", onClick);
  }

  return {
    dispose: () => {
      if (onClick) container.removeEventListener("click", onClick);
      chart.dispose();
    },
  };
}

/* ── helpers ──────────────────────────────────────────────────────────────── */

/** Apply an alpha to a hex/rgb color string for axis/grid tints. */
function toHexA(color: string, alpha: number): string {
  // Accept #RRGGBB → #RRGGBBAA. Leave rgba()/other formats untouched (lcjs
  // ColorHEX only needs hex; non-hex inputs fall back to the base color).
  if (/^#[0-9a-fA-F]{6}$/.test(color)) {
    const a = Math.round(Math.max(0, Math.min(1, alpha)) * 255)
      .toString(16)
      .padStart(2, "0");
    return `${color}${a}`;
  }
  return color;
}
