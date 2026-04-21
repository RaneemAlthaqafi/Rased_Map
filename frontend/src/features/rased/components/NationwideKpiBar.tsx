"use client";

import { useMemo } from "react";
import { useI18n } from "@/lib/i18n/context";
import type {
  CongestionFilter,
  DateRange,
  PortTrafficSnapshot,
  Timeframe,
} from "../types";
import { formatCompact, formatNum } from "../lib/format";

interface Props {
  snapshots: PortTrafficSnapshot[];
  timeframe: Timeframe;
  onTimeframe: (t: Timeframe) => void;
  congestionFilter: CongestionFilter;
  onCongestion: (f: CongestionFilter) => void;
  dateRange: DateRange | null;
  onDateRange: (r: DateRange | null) => void;
}

function todayKey(): string {
  return new Date().toISOString().slice(0, 10);
}

export function NationwideKpiBar({
  snapshots,
  timeframe,
  onTimeframe,
  congestionFilter,
  onCongestion,
  dateRange,
  onDateRange,
}: Props) {
  const { lang } = useI18n();
  const isAr = lang === "ar";

  const roll = useMemo(() => {
    const vehicles = snapshots.reduce(
      (s, x) => s + x.inboundVehicles + x.outboundVehicles,
      0
    );
    const passengers = snapshots.reduce((s, x) => s + x.passengers, 0);
    const trucks = snapshots.reduce((s, x) => s + x.trucks, 0);
    const congestedPorts = snapshots.filter(
      (x) => x.congestionLevel === "high" || x.congestionLevel === "severe"
    ).length;
    return { vehicles, passengers, trucks, congestedPorts };
  }, [snapshots]);

  const timeframes: Array<{ k: Timeframe; ar: string; en: string }> = [
    { k: "week", ar: "أسبوع", en: "Week" },
    { k: "month", ar: "شهر", en: "Month" },
  ];

  const congLevels: Array<{ k: CongestionFilter; ar: string; en: string; color: string }> = [
    { k: "all", ar: "الكل", en: "All", color: "#d0dae8" },
    { k: "severe", ar: "شديد", en: "Severe", color: "#E84A41" },
    { k: "high", ar: "عالٍ", en: "High", color: "#FABB33" },
    { k: "moderate", ar: "متوسط", en: "Moderate", color: "#0996D4" },
    { k: "low", ar: "منخفض", en: "Low", color: "#4FBBBD" },
  ];

  const today = todayKey();
  const rFrom = dateRange?.from ?? "";
  const rTo = dateRange?.to ?? "";

  const clearRange = () => onDateRange(null);
  const setFrom = (v: string) => {
    const to = rTo || today;
    onDateRange(v ? { from: v, to } : null);
  };
  const setTo = (v: string) => {
    const from = rFrom || today;
    onDateRange(v ? { from, to: v } : null);
  };

  return (
    <div className="rased-kpi-bar" dir={isAr ? "rtl" : "ltr"}>
      <div className="rased-kpi-bar-metrics">
        <div className="rased-kpi-bar-item">
          <div className="rased-kpi-bar-val">{formatCompact(roll.vehicles, lang)}</div>
          <div className="rased-kpi-bar-lbl">{isAr ? "حركة حالية (مركبة/س)" : "Live vehicles / hr"}</div>
        </div>
        <div className="rased-kpi-bar-sep" />
        <div className="rased-kpi-bar-item">
          <div className="rased-kpi-bar-val">{formatCompact(roll.passengers, lang)}</div>
          <div className="rased-kpi-bar-lbl">{isAr ? "مسافرون متحركون" : "Passengers in motion"}</div>
        </div>
        <div className="rased-kpi-bar-sep" />
        <div className="rased-kpi-bar-item">
          <div className="rased-kpi-bar-val">{formatCompact(roll.trucks, lang)}</div>
          <div className="rased-kpi-bar-lbl">{isAr ? "شاحنات نشطة" : "Active cargo"}</div>
        </div>
        <div className="rased-kpi-bar-sep" />
        <div className="rased-kpi-bar-item">
          <div className="rased-kpi-bar-val">
            {formatNum(roll.congestedPorts, lang)}
            <span className="rased-kpi-bar-val-suffix">/{snapshots.length}</span>
          </div>
          <div className="rased-kpi-bar-lbl">{isAr ? "منافذ مزدحمة" : "Congested ports"}</div>
        </div>
      </div>

      <div className="rased-kpi-bar-filters">
        <div className="rased-kpi-bar-filter">
          <span className="rased-kpi-bar-filter-lbl">
            {isAr ? "الفترة" : "Timeframe"}
          </span>
          <div className="rased-segment">
            {timeframes.map((t) => (
              <button
                key={t.k}
                type="button"
                className={`rased-segment-btn ${timeframe === t.k ? "is-active" : ""}`}
                onClick={() => onTimeframe(t.k)}
              >
                {isAr ? t.ar : t.en}
              </button>
            ))}
          </div>
        </div>

        <div className="rased-kpi-bar-filter">
          <span className="rased-kpi-bar-filter-lbl">
            {isAr ? "من / إلى" : "From / To"}
          </span>
          <div className="rased-daterange">
            <input
              type="date"
              className="rased-date-input"
              value={rFrom}
              onChange={(e) => setFrom(e.target.value)}
              aria-label={isAr ? "من" : "From"}
            />
            <span className="rased-daterange-sep">–</span>
            <input
              type="date"
              className="rased-date-input"
              value={rTo}
              onChange={(e) => setTo(e.target.value)}
              aria-label={isAr ? "إلى" : "To"}
            />
            {dateRange && (
              <button
                type="button"
                className="rased-daterange-clear"
                onClick={clearRange}
                title={isAr ? "مسح" : "Clear"}
                aria-label={isAr ? "مسح" : "Clear"}
              >
                ✕
              </button>
            )}
          </div>
        </div>

        <div className="rased-kpi-bar-filter">
          <span className="rased-kpi-bar-filter-lbl">
            {isAr ? "الازدحام" : "Congestion"}
          </span>
          <div className="rased-segment">
            {congLevels.map((c) => (
              <button
                key={c.k}
                type="button"
                className={`rased-segment-btn rased-segment-cong ${congestionFilter === c.k ? "is-active" : ""}`}
                onClick={() => onCongestion(c.k)}
                title={isAr ? c.ar : c.en}
              >
                <span
                  className="rased-segment-dot"
                  style={{ background: c.color, boxShadow: `0 0 6px ${c.color}` }}
                />
                <span className="rased-segment-label">{isAr ? c.ar : c.en}</span>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
