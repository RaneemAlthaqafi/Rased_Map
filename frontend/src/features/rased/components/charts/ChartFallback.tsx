"use client";

import type { RasedLightningChartProps, RasedChartSeries } from "./chartTypes";
import { AR } from "./chartTypes";
import { resolveColors, CHART_PALETTE } from "./chartTheme";
import { chartNum } from "./chartFormat";

/**
 * Readable static fallback used when LightningChart can't initialize (no WebGL,
 * load failure, SSR safety net). Non-interactive but still answers the core
 * questions: which lines, where the peak is, what the axes mean. Keeps the
 * dashboard usable instead of crashing.
 */
export function ChartFallback(props: RasedLightningChartProps) {
  const {
    series,
    showLastYear,
    titleAr,
    xAxisTitleAr,
    yAxisTitleAr,
    height = 320,
    mode = "dark",
    lang = "ar",
    peakPoint,
  } = props;
  const colors = resolveColors(mode);

  const visible: RasedChartSeries[] = series.filter(
    (s) => (s.key !== "lastYear" || showLastYear) && s.points.some((p) => p.value != null),
  );

  const W = 640;
  const H = Math.max(160, height - 40);
  const padL = 16;
  const padR = 16;
  const padT = 14;
  const padB = 30;
  const innerW = W - padL - padR;
  const innerH = H - padT - padB;

  const ref =
    [...visible].sort(
      (a, b) =>
        b.points.filter((p) => p.value != null).length -
        a.points.filter((p) => p.value != null).length,
    )[0] ?? visible[0];
  const allX = (ref?.points ?? []).map((p) => p.x);
  const minX = allX.length ? Math.min(...allX) : 0;
  const maxX = allX.length ? Math.max(...allX) : 1;
  const yMax = Math.max(1, ...visible.flatMap((s) => s.points.map((p) => p.value ?? 0))) * 1.12;

  const xAt = (x: number) => padL + ((x - minX) / Math.max(1, maxX - minX)) * innerW;
  const yAt = (v: number) => padT + (1 - v / yMax) * innerH;

  const pathFor = (s: RasedChartSeries): string => {
    const segs: string[] = [];
    let cur: string[] = [];
    s.points.forEach((p) => {
      if (p.value == null) {
        if (cur.length > 1) segs.push(`M ${cur.join(" L ")}`);
        cur = [];
      } else {
        cur.push(`${xAt(p.x).toFixed(1)},${yAt(p.value).toFixed(1)}`);
      }
    });
    if (cur.length > 1) segs.push(`M ${cur.join(" L ")}`);
    return segs.join(" ");
  };

  // Peak from primary series.
  const primary =
    visible.find((s) => s.key === "actual") ?? visible.find((s) => s.key === "expected") ?? visible[0];
  let peak: { x: number; value: number; labelAr: string } | null = null;
  for (const p of primary?.points ?? []) {
    if (p.value == null) continue;
    if (!peak || p.value > peak.value) peak = { x: p.x, value: p.value, labelAr: p.labelAr };
  }

  const tickIdx = decimate((ref?.points ?? []).map((p) => p.x));

  return (
    <div className={`rased-lc rased-lc-fallback rased-lc-${mode}`} dir={lang === "ar" ? "rtl" : "ltr"}>
      <div className="rased-lc-head">
        <div className="rased-lc-head-text">
          <h3 className="rased-lc-title">{titleAr}</h3>
          <p className="rased-lc-takeaway">{AR.fallbackNote}</p>
        </div>
      </div>

      {peak ? (
        <div className="rased-lc-peak-chip">
          <span className="rased-lc-peak-dot" aria-hidden />
          <span className="rased-lc-peak-label">{peakPoint?.labelAr ?? AR.peak}</span>
          <span className="rased-lc-peak-x">{peak.labelAr}</span>
          <strong className="rased-lc-peak-val">{chartNum(Math.round(peak.value), lang)}</strong>
        </div>
      ) : null}

      <div className="rased-lc-legend" aria-hidden>
        {visible.map((s) => (
          <span key={s.key} className="rased-lc-legend-item">
            <i className="rased-lc-legend-line" style={{ background: s.color }} />
            {s.labelAr}
          </span>
        ))}
      </div>

      {visible.length ? (
        <svg viewBox={`0 0 ${W} ${H}`} width="100%" height={H} preserveAspectRatio="none" role="img" aria-label={titleAr}>
          {/* horizontal gridlines */}
          {[0.25, 0.5, 0.75, 1].map((f) => (
            <line
              key={f}
              x1={padL}
              x2={W - padR}
              y1={padT + innerH * (1 - f)}
              y2={padT + innerH * (1 - f)}
              stroke={colors.grid}
              strokeWidth="1"
            />
          ))}
          {visible.map((s) => (
            <path
              key={s.key}
              d={pathFor(s)}
              fill="none"
              stroke={s.color}
              strokeWidth={s.key === "actual" ? 2.6 : 2.2}
              strokeDasharray={s.dash || s.key === "lastYear" ? (s.key === "lastYear" ? "2 4" : "6 4") : undefined}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          ))}
          {peak ? (
            <circle cx={xAt(peak.x)} cy={yAt(peak.value)} r="5" fill={CHART_PALETTE.peak} stroke={colors.background === "transparent" ? "#04252a" : "#fff"} strokeWidth="1.5" />
          ) : null}
          {tickIdx.map((xi) => {
            const lbl = ref?.points.find((p) => p.x === xi)?.labelAr ?? "";
            return (
              <text key={xi} x={xAt(xi)} y={H - 8} fontSize="12" fill={colors.axisText} textAnchor="middle">
                {lbl}
              </text>
            );
          })}
        </svg>
      ) : (
        <div className="rased-lc-empty">{AR.noData}</div>
      )}

      <div className="rased-lc-axis-titles" dir={lang === "ar" ? "rtl" : "ltr"}>
        <span>{yAxisTitleAr}</span>
        <span>{xAxisTitleAr}</span>
      </div>
    </div>
  );
}

function decimate(indices: number[]): number[] {
  const n = indices.length;
  if (n <= 9) return indices;
  const step = Math.ceil(n / 8);
  const out: number[] = [];
  for (let i = 0; i < n; i += step) out.push(indices[i]);
  const last = indices[n - 1];
  if (out.length && out[out.length - 1] !== last) out.push(last);
  return out;
}
