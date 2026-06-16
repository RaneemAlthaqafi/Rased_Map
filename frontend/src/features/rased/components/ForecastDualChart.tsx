"use client";

import { useMemo, useState } from "react";
import type { ForecastPoint } from "@/lib/api/rased-api";
import { formatNum } from "../lib/format";

interface Props {
  rows: ForecastPoint[];
  lang: "ar" | "en";
}

const AR_WEEKDAY = ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];
const EN_WEEKDAY = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/**
 * Two stacked line charts per group:
 *   • Top: Actual (solid) — only days where an observation exists
 *   • Bottom: Predicted (dashed) — full horizon
 * A vertical cursor line highlights the hovered day and shows a tooltip.
 * Groups with no rows at all are skipped entirely.
 */
export function ForecastDualChart({ rows, lang }: Props) {
  const isAr = lang === "ar";

  const byGroup = useMemo(() => {
    const map = new Map<number, ForecastPoint[]>();
    rows.forEach((r) => {
      const list = map.get(r.group) ?? [];
      list.push(r);
      map.set(r.group, list);
    });
    // Sort each group's points by date.
    map.forEach((list) => list.sort((a, b) => a.date.localeCompare(b.date)));
    return map;
  }, [rows]);

  const groupOrder = [1, 2, 3, 4];
  const availableGroups = groupOrder.filter((g) => {
    const list = byGroup.get(g);
    return list && list.length > 0;
  });

  if (availableGroups.length === 0) return null;

  return (
    <div className="rased-dual-chart-wrap">
      {availableGroups.map((g) => (
        <GroupCard key={g} group={g} rows={byGroup.get(g) ?? []} isAr={isAr} lang={lang} />
      ))}
    </div>
  );
}

function groupLabel(g: number, isAr: boolean): string {
  if (isAr) {
    return g === 1 ? "مسافرون · قدوم"
      : g === 2 ? "مسافرون · مغادرة"
      : g === 3 ? "شحن · قدوم"
      : "شحن · مغادرة";
  }
  return g === 1 ? "Passengers · Arrival"
    : g === 2 ? "Passengers · Departure"
    : g === 3 ? "Cargo · Arrival"
    : "Cargo · Departure";
}

function groupAccent(g: number): string {
  // Passengers orange (distinct from actual teal), cargo amber.
  return g === 1 || g === 2 ? "#F08C3A" : "#FABB33";
}

function GroupCard({
  group,
  rows,
  isAr,
  lang,
}: {
  group: number;
  rows: ForecastPoint[];
  isAr: boolean;
  lang: "ar" | "en";
}) {
  const accent = groupAccent(group);
  const hasAnyActual = rows.some((r) => r.actual != null);

  return (
    <div className="rased-dual-chart">
      <div className="rased-dual-chart-head">
        <span className="rased-dual-chart-dot" style={{ background: accent, boxShadow: `0 0 8px ${accent}` }} />
        <h3 className="rased-dual-chart-title">{groupLabel(group, isAr)}</h3>
      </div>

      <div className="rased-dual-chart-stack">
        <MiniLineChart
          rows={rows}
          metric="actual"
          accent="#4FBBBD"
          titleAr="الفعلي"
          titleEn="Actual"
          isAr={isAr}
          lang={lang}
          dashed={false}
          showEmptyNote={!hasAnyActual}
        />
        <MiniLineChart
          rows={rows}
          metric="predicted"
          accent={accent}
          titleAr="متوقّع"
          titleEn="Expected"
          isAr={isAr}
          lang={lang}
          dashed
        />
      </div>
    </div>
  );
}

function MiniLineChart({
  rows,
  metric,
  accent,
  titleAr,
  titleEn,
  isAr,
  lang,
  dashed,
  showEmptyNote,
}: {
  rows: ForecastPoint[];
  metric: "actual" | "predicted";
  accent: string;
  titleAr: string;
  titleEn: string;
  isAr: boolean;
  lang: "ar" | "en";
  dashed: boolean;
  showEmptyNote?: boolean;
}) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const w = 320;
  const h = 70;
  const padX = 6;
  const padY = 8;

  const values = rows.map((r) => (metric === "actual" ? r.actual : r.predicted));
  const hasData = values.some((v) => v != null);
  const max = Math.max(1, ...values.filter((v): v is number => v != null));

  const xAt = (i: number) => padX + (i / Math.max(1, rows.length - 1)) * (w - padX * 2);
  const yAt = (v: number) => padY + (1 - v / max) * (h - padY * 2);

  // Build the line path, breaking on gaps (null values).
  const segments: string[] = [];
  let currentSeg: string[] = [];
  rows.forEach((r, i) => {
    const v = metric === "actual" ? r.actual : r.predicted;
    if (v == null) {
      if (currentSeg.length > 1) segments.push(`M ${currentSeg.join(" L ")}`);
      currentSeg = [];
      return;
    }
    currentSeg.push(`${xAt(i).toFixed(1)},${yAt(v).toFixed(1)}`);
  });
  if (currentSeg.length > 1) segments.push(`M ${currentSeg.join(" L ")}`);
  const linePath = segments.join(" ");

  // "Today" marker — first row where both dates match today.
  const today = new Date().toISOString().slice(0, 10);
  const todayIdx = rows.findIndex((r) => r.date === today);

  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const svg = e.currentTarget;
    const rect = svg.getBoundingClientRect();
    if (!rect.width || rows.length === 0) return;
    const relX = e.clientX - rect.left;
    const frac = Math.max(0, Math.min(1, relX / rect.width));
    setHoverIdx(Math.round(frac * (rows.length - 1)));
  };
  const onLeave = () => setHoverIdx(null);

  const hovered = hoverIdx != null ? rows[hoverIdx] : null;
  const hoveredVal = hovered ? (metric === "actual" ? hovered.actual : hovered.predicted) : null;
  const hoveredDow = hovered ? new Date(hovered.date + "T00:00:00Z").getUTCDay() : 0;
  const hoveredDay = hovered ? (isAr ? AR_WEEKDAY[hoveredDow] : EN_WEEKDAY[hoveredDow]) : "";
  const hoveredDate = hovered
    ? new Date(hovered.date + "T00:00:00Z").toLocaleDateString(
        isAr ? "ar-SA-u-ca-gregory-nu-latn" : "en-US",
        { month: "short", day: "numeric", year: "numeric" }
      )
    : "";
  const hoverPct = hoverIdx != null ? (hoverIdx / Math.max(1, rows.length - 1)) * 100 : 0;
  const tooltipFlip = hoverPct > 70;

  return (
    <div className="rased-dual-line">
      <div className="rased-dual-line-head">
        <span className="rased-dual-line-title">
          {isAr ? titleAr : titleEn}
        </span>
        {hovered && hoveredVal != null && (
          <span className="rased-dual-line-val" style={{ color: accent }}>
            {formatNum(hoveredVal, lang)}
          </span>
        )}
      </div>

      <div className="rased-dual-line-chart">
        {hasData ? (
          <svg
            viewBox={`0 0 ${w} ${h}`}
            width="100%"
            height={h}
            preserveAspectRatio="none"
            onPointerMove={onMove}
            onPointerLeave={onLeave}
            aria-hidden
          >
            <path
              d={linePath}
              fill="none"
              stroke={accent}
              strokeWidth={dashed ? 1.5 : 2}
              strokeDasharray={dashed ? "4 3" : undefined}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            {todayIdx >= 0 && (
              <line
                x1={xAt(todayIdx)}
                x2={xAt(todayIdx)}
                y1={padY - 2}
                y2={h - padY}
                stroke="#FABB33"
                strokeDasharray="3 3"
                strokeWidth="1"
                opacity="0.65"
              />
            )}
            {hoverIdx != null && hoveredVal != null && (
              <>
                <line
                  x1={xAt(hoverIdx)}
                  x2={xAt(hoverIdx)}
                  y1={padY}
                  y2={h - padY}
                  stroke="#f4f7fd"
                  strokeWidth="0.6"
                  opacity="0.45"
                />
                <circle cx={xAt(hoverIdx)} cy={yAt(hoveredVal)} r="3" fill={accent} stroke="#04252a" strokeWidth="1" />
              </>
            )}
          </svg>
        ) : (
          <div className="rased-dual-empty">
            {showEmptyNote
              ? (isAr ? "لا توجد بيانات فعلية لهذا القسم" : "No actual data available for this segment")
              : (isAr ? "لا توجد بيانات" : "No data")}
          </div>
        )}

        {hovered && hoveredVal != null && (
          <div
            className={`rased-dual-tooltip ${tooltipFlip ? "flip" : ""}`}
            style={{ insetInlineStart: `${Math.max(4, Math.min(96, hoverPct))}%` }}
          >
            <span className="rased-dual-tip-day">{hoveredDay}</span>
            <span className="rased-dual-tip-date">{hoveredDate}</span>
          </div>
        )}
      </div>
    </div>
  );
}
