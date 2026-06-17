"use client";

import { useMemo } from "react";
import { useI18n } from "@/lib/i18n/context";
import type {
  CongestionFilter,
  DateRange,
  PanelSegment,
  PortTrafficSnapshot,
  Timeframe,
} from "../types";
import { isCongestedSnapshot } from "../lib/congestion";
import { formatCompact, formatNum } from "../lib/format";

interface Props {
  snapshots: PortTrafficSnapshot[];
  timeframe: Timeframe;
  onTimeframe: (t: Timeframe) => void;
  congestionFilter: CongestionFilter;
  onCongestion: (f: CongestionFilter) => void;
  dateRange: DateRange | null;
  onDateRange: (r: DateRange | null) => void;
  selectedPortCd?: string | null;
  /** Shared movement segment (drives the نوع التدفق → نوع الحركة filter). */
  segment?: PanelSegment;
  onSegmentChange?: (s: PanelSegment) => void;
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
  selectedPortCd,
  segment,
  onSegmentChange,
}: Props) {
  const { lang } = useI18n();
  const isAr = lang === "ar";

  // نوع التدفق (passengers/trucks) → نوع الحركة, mapped onto the shared segment:
  //  passengers → قدوم(car_in) / مغادرة(car_out); trucks → استيراد(truck_in) / تصدير(truck_out).
  const flow: "passengers" | "trucks" =
    segment === "truck_in" || segment === "truck_out" ? "trucks" : "passengers";
  const movementOptions: Array<{ seg: PanelSegment; ar: string; en: string }> =
    flow === "trucks"
      ? [
          { seg: "truck_in", ar: "استيراد", en: "Import" },
          { seg: "truck_out", ar: "تصدير", en: "Export" },
        ]
      : [
          { seg: "car_in", ar: "قدوم", en: "Arrival" },
          { seg: "car_out", ar: "مغادرة", en: "Departure" },
        ];

  // When a port is selected, narrow the KPI math to that port only — so the
  // numbers in the top bar match what the user is actually looking at on the
  // map / panel. With no selection the metrics roll up across all ports.
  const scope = useMemo(() => {
    if (!selectedPortCd) return snapshots;
    const hit = snapshots.filter((s) => s.portCd === selectedPortCd);
    return hit.length ? hit : snapshots;
  }, [snapshots, selectedPortCd]);

  const roll = useMemo(() => {
    const passengers = scope.reduce((s, x) => s + x.passengers, 0);
    const trucks = scope.reduce((s, x) => s + x.trucks, 0);
    const dailyVehicles = passengers + trucks;
    const vehiclesPerHr = Math.round(dailyVehicles / 24);
    // Global-only metric: how many ports are currently in the high/severe
    // bucket. Meaningless when looking at a single port, so hidden below.
    const congestedPorts = snapshots.filter(isCongestedSnapshot).length;
    return { vehicles: vehiclesPerHr, passengers, trucks, congestedPorts };
  }, [scope, snapshots]);

  const portScoped = !!selectedPortCd;

  const timeframes: Array<{ k: Timeframe; ar: string; en: string }> = [
    { k: "day", ar: "اليوم", en: "Day" },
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
      <div className={`rased-kpi-bar-metrics ${portScoped ? "is-port-scoped" : ""}`}>
        <div className="rased-kpi-bar-item" title={isAr ? "حركة الساعة الواحدة بالمتوسط (إجمالي اليوم المتوقع ÷ 24)" : "Average traffic in one hour (today's predicted total ÷ 24)"}>
          <div className="rased-kpi-bar-val">{formatCompact(roll.vehicles, lang)}</div>
          <div className="rased-kpi-bar-lbl">
            {portScoped
              ? (isAr ? "الحركة المتوقعة — لهذا المنفذ" : "Predicted traffic — this port")
              : (isAr ? "الحركة المتوقعة" : "Predicted traffic")}
          </div>
        </div>
        <div className="rased-kpi-bar-sep" />
        <div className="rased-kpi-bar-item" title={isAr ? "إجمالي المسافرين المتوقّع لليوم (قدوم + مغادرة)" : "Today's predicted passengers (Arrival + Departure)"}>
          <div className="rased-kpi-bar-val">{formatCompact(roll.passengers, lang)}</div>
          <div className="rased-kpi-bar-lbl">
            {portScoped
              ? (isAr ? "الركاب اليوم — لهذا المنفذ" : "Passengers today (this port)")
              : (isAr ? "الركاب اليوم" : "Passengers today")}
          </div>
        </div>
        <div className="rased-kpi-bar-sep" />
        <div className="rased-kpi-bar-item" title={isAr ? "إجمالي الشحن المتوقّع لليوم (استيراد + تصدير)" : "Today's predicted cargo (Import + Export)"}>
          <div className="rased-kpi-bar-val">{formatCompact(roll.trucks, lang)}</div>
          <div className="rased-kpi-bar-lbl">
            {portScoped
              ? (isAr ? "الشحن اليوم — لهذا المنفذ" : "Cargo today (this port)")
              : (isAr ? "الشحن اليوم" : "Cargo today")}
          </div>
        </div>
        {!portScoped && (
          <>
            <div className="rased-kpi-bar-sep" />
            <div className="rased-kpi-bar-item">
              <div className="rased-kpi-bar-val">
                {formatNum(roll.congestedPorts, lang)}
                <span className="rased-kpi-bar-val-suffix">/{snapshots.length}</span>
              </div>
              <div className="rased-kpi-bar-lbl">{isAr ? "منافذ مزدحمة" : "Congested ports"}</div>
            </div>
          </>
        )}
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
            {isAr ? "نطاق التاريخ" : "Date range"}
          </span>
          <div className="rased-daterange">
            <label className="rased-daterange-field">
              <span className="rased-daterange-field-lbl">{isAr ? "من" : "From"}</span>
              <input
                type="date"
                className="rased-date-input"
                value={rFrom}
                onChange={(e) => setFrom(e.target.value)}
              />
            </label>
            <span className="rased-daterange-arrow">›</span>
            <label className="rased-daterange-field">
              <span className="rased-daterange-field-lbl">{isAr ? "إلى" : "To"}</span>
              <input
                type="date"
                className="rased-date-input"
                value={rTo}
                onChange={(e) => setTo(e.target.value)}
              />
            </label>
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

        {!selectedPortCd && (
          <div className="rased-kpi-bar-filter">
            <span className="rased-kpi-bar-filter-lbl">
              {isAr ? "مستوى الازدحام" : "Congestion level"}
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
        )}

        {onSegmentChange && (
          <>
            <div className="rased-kpi-bar-filter">
              <span className="rased-kpi-bar-filter-lbl">{isAr ? "نوع التدفق" : "Flow type"}</span>
              <div className="rased-segment">
                <button
                  type="button"
                  className={`rased-segment-btn ${flow === "passengers" ? "is-active" : ""}`}
                  onClick={() => onSegmentChange("car_in")}
                >
                  {isAr ? "مسافرين" : "Passengers"}
                </button>
                <button
                  type="button"
                  className={`rased-segment-btn ${flow === "trucks" ? "is-active" : ""}`}
                  onClick={() => onSegmentChange("truck_in")}
                >
                  {isAr ? "شاحنات" : "Trucks"}
                </button>
              </div>
            </div>

            <div className="rased-kpi-bar-filter">
              <span className="rased-kpi-bar-filter-lbl">{isAr ? "نوع الحركة" : "Movement"}</span>
              <div className="rased-segment">
                {movementOptions.map((m) => (
                  <button
                    key={m.seg}
                    type="button"
                    className={`rased-segment-btn ${segment === m.seg ? "is-active" : ""}`}
                    onClick={() => onSegmentChange(m.seg)}
                  >
                    {isAr ? m.ar : m.en}
                  </button>
                ))}
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
