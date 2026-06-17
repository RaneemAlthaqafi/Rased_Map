"use client";

import { useEffect, useMemo, useState } from "react";
import { fetchHourlyForecast, type HourlyForecastPoint } from "@/lib/api/rased-api";
import { formatNum } from "../lib/format";

interface Props {
  portCd: number;
  group: number;
  date: string;
  lang: "ar" | "en";
  accent?: string;
}

/**
 * 24-hour prediction curve for a single (port, group, date).
 *
 * Rendered as a line chart (with area fill) rather than bars, because with a
 * 24-point daily cycle the shape of the curve (peak hours, valleys, overnight
 * dips) carries more information than discrete bar magnitudes.
 *
 * Per product spec: only hourly *predictions* exist — hourly actuals are
 * intentionally not tracked.
 */
export function HourlyForecastChart({ portCd, group, date, lang, accent = "#F08C3A" }: Props) {
  const isAr = lang === "ar";
  const [rows, setRows] = useState<HourlyForecastPoint[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(false);
    fetchHourlyForecast({ port_cd: portCd, group, date })
      .then((r) => { if (!cancelled) { setRows(r); setLoading(false); } })
      .catch(() => { if (!cancelled) { setError(true); setLoading(false); } });
    return () => { cancelled = true; };
  }, [portCd, group, date]);

  // Fill 0..23 so the x-axis is always a full day, even with sparse data.
  const slots = useMemo(() => {
    const map = new Map<number, number | null>();
    (rows ?? []).forEach((r) => { map.set(r.hour, r.predicted); });
    return Array.from({ length: 24 }, (_, h) => ({
      hour: h,
      predicted: map.has(h) ? (map.get(h) ?? null) : null,
    }));
  }, [rows]);

  const values = slots.map((s) => s.predicted);
  const hasAny = values.some((v) => v != null && v > 0);
  const max = Math.max(1, ...values.filter((v): v is number => v != null));
  const total = values.reduce<number>((s, v) => s + (v ?? 0), 0);
  const peakIdx = values.reduce<number>(
    (best, v, i, arr) => (v != null && v > (arr[best] ?? -Infinity) ? i : best),
    values.findIndex((v) => v != null),
  );

  // Chart geometry
  const W = 320;
  const H = 150;
  const padX = 16;
  const padTop = 16;
  const padBottom = 28;
  const innerW = W - padX * 2;
  const innerH = H - padTop - padBottom;

  const xAt = (h: number) => padX + (h / 23) * innerW;
  const yAt = (v: number) => padTop + (1 - v / max) * innerH;

  // Build line path (breaks on nulls so missing hours don't draw a line)
  const segments: string[] = [];
  let cur: string[] = [];
  values.forEach((v, i) => {
    if (v == null) { if (cur.length > 1) segments.push(`M ${cur.join(" L ")}`); cur = []; }
    else cur.push(`${xAt(i).toFixed(1)},${yAt(v).toFixed(1)}`);
  });
  if (cur.length > 1) segments.push(`M ${cur.join(" L ")}`);
  const linePath = segments.join(" ");

  // Area fill under the continuous portion
  let areaPath = "";
  if (linePath) {
    const firstValid = values.findIndex((v) => v != null);
    let lastValid = -1;
    for (let i = values.length - 1; i >= 0; i--) {
      if (values[i] != null) { lastValid = i; break; }
    }
    if (firstValid >= 0 && lastValid > firstValid) {
      areaPath = `${linePath} L ${xAt(lastValid).toFixed(1)},${(padTop + innerH).toFixed(1)} L ${xAt(firstValid).toFixed(1)},${(padTop + innerH).toFixed(1)} Z`;
    }
  }

  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (!rect.width) return;
    const frac = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    setHoverIdx(Math.round(frac * 23));
  };

  // 12-hour AM/PM formatter (e.g. 0 → "12:00 AM", 13 → "1:00 PM"). Arabic
  // uses the same digits but ص (morning) / م (evening).
  const fmtHour12 = (h: number): string => {
    const period = isAr ? (h >= 12 ? "م" : "ص") : (h >= 12 ? "PM" : "AM");
    const hour12 = h % 12 === 0 ? 12 : h % 12;
    return `${hour12}:00 ${period}`;
  };

  const hovered = hoverIdx != null ? slots[hoverIdx] : null;
  const hoveredLabel = hovered
    ? `${fmtHour12(hovered.hour)} — ${fmtHour12((hovered.hour + 1) % 24)}`
    : "";

  return (
    <div className="rased-hourly-card" dir={isAr ? "rtl" : "ltr"}>
      <div className="rased-hourly-head">
        <div>
          <h3 className="rased-hourly-title">
            {isAr ? "التوزيع بالساعات للتنبؤ" : "Hourly forecast distribution"}
          </h3>
          <p className="rased-hourly-sub">
            {isAr ? "٢٤ ساعة · توقع" : "24h · prediction"}
          </p>
        </div>
        {hasAny && !loading && (
          <div className="rased-hourly-kpis">
            <div className="rased-hourly-kpi">
              <span className="rased-hourly-kpi-val">{formatNum(Math.round(total), lang)}</span>
              <span className="rased-hourly-kpi-lbl">{isAr ? "الإجمالي اليومي" : "Daily total"}</span>
            </div>
            <div className="rased-hourly-kpi">
              <span className="rased-hourly-kpi-val" style={{ color: accent }}>
                {fmtHour12(peakIdx >= 0 ? peakIdx : 0)}
              </span>
              <span className="rased-hourly-kpi-lbl">{isAr ? "ذروة الساعة" : "Peak hour"}</span>
            </div>
          </div>
        )}
      </div>

      {loading ? (
        <div className="rased-dual-empty">{isAr ? "جارٍ التحميل…" : "Loading…"}</div>
      ) : error ? (
        <div className="rased-dual-empty">{isAr ? "تعذّر جلب البيانات الساعية" : "Could not load hourly data"}</div>
      ) : !hasAny ? (
        <div className="rased-dual-empty">
          {isAr ? "لا توجد بيانات ساعية لهذا اليوم" : "No hourly data for this date"}
        </div>
      ) : (
        <>
          <div className="rased-hourly-chart-wrap">
            <svg
              viewBox={`0 0 ${W} ${H}`}
              width="100%"
              height={H}
              preserveAspectRatio="none"
              onPointerMove={onMove}
              onPointerLeave={() => setHoverIdx(null)}
              aria-hidden
            >
              {/* Baseline */}
              <line
                x1={padX} x2={W - padX}
                y1={padTop + innerH} y2={padTop + innerH}
                stroke="rgba(255,255,255,0.08)" strokeWidth="0.8"
              />

              {/* Area fill */}
              {areaPath && <path d={areaPath} fill={accent} fillOpacity="0.16" />}

              {/* Line */}
              {linePath && (
                <path
                  d={linePath}
                  stroke={accent}
                  strokeWidth="2.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  fill="none"
                />
              )}

              {/* Peak marker */}
              {peakIdx >= 0 && values[peakIdx] != null && (
                <>
                  <circle
                    cx={xAt(peakIdx)} cy={yAt(values[peakIdx] as number)}
                    r="4" fill="#FABB33" stroke="#04252a" strokeWidth="1.4"
                  />
                </>
              )}

              {/* Hover crosshair */}
              {hoverIdx != null && values[hoverIdx] != null && (
                <>
                  <line
                    x1={xAt(hoverIdx)} x2={xAt(hoverIdx)}
                    y1={padTop} y2={padTop + innerH}
                    stroke="#f4f7fd" strokeOpacity="0.4" strokeWidth="0.8"
                  />
                  <circle
                    cx={xAt(hoverIdx)} cy={yAt(values[hoverIdx] as number)}
                    r="3.5" fill={accent} stroke="#04252a" strokeWidth="1.2"
                  />
                </>
              )}

              {/* X-axis labels every 3 hours, 12-hour format */}
              {[0, 3, 6, 9, 12, 15, 18, 21].map((h) => {
                const hour12 = h % 12 === 0 ? 12 : h % 12;
                const period = isAr ? (h >= 12 ? "م" : "ص") : (h >= 12 ? "p" : "a");
                return (
                  <text
                    key={h}
                    x={xAt(h)} y={H - 6}
                    fontSize="9" fill="#9bb5cc" textAnchor="middle"
                  >
                    {`${hour12}${period}`}
                  </text>
                );
              })}
            </svg>
          </div>

          <div className="rased-hourly-readout">
            {hovered && hovered.predicted != null ? (
              <>
                <span className="rased-hourly-readout-hour">{hoveredLabel}</span>
                <span className="rased-hourly-readout-val" style={{ color: accent }}>
                  {formatNum(Math.round(hovered.predicted), lang)}
                </span>
              </>
            ) : (
              <span className="rased-hourly-readout-hint">
                {isAr ? "مرّر على المنحنى للتفاصيل" : "Hover the curve for details"}
              </span>
            )}
          </div>
        </>
      )}
    </div>
  );
}
