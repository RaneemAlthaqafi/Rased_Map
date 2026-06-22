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
import { congestionFilterMatches, isCongestedSnapshot } from "../lib/congestion";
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
  panelSegment?: PanelSegment;
  onPanelSegmentChange?: (s: PanelSegment) => void;
  passengerDirection?: 1 | 2;
  onPassengerDirectionChange?: (group: 1 | 2) => void;
  cargoDirection?: 3 | 4;
  onCargoDirectionChange?: (group: 3 | 4) => void;
}

type KpiIconType = "traffic" | "passengers" | "cargo" | "congestion";
type FlowType = "passengers" | "cargo";

function todayKey(): string {
  return new Date().toISOString().slice(0, 10);
}

function passengerSegment(direction: 1 | 2): PanelSegment {
  return direction === 2 ? "car_out" : "car_in";
}

function cargoSegment(direction: 3 | 4): PanelSegment {
  return direction === 4 ? "truck_out" : "truck_in";
}

function KpiIcon({ type }: { type: KpiIconType }) {
  return (
    <span className={`rased-kpi-icon rased-kpi-icon-${type}`} aria-hidden="true">
      {type === "traffic" && (
        <svg viewBox="0 0 24 24">
          <path d="M4 18V6" />
          <path d="M4 18h16" />
          <path d="M7 15l3-4 3 2 4-7" />
          <path d="M17 6h3v3" />
        </svg>
      )}
      {type === "passengers" && (
        <svg viewBox="0 0 24 24">
          <circle cx="9" cy="7.5" r="3" />
          <path d="M3.5 20c0-3.6 2.5-6 5.5-6s5.5 2.4 5.5 6" />
          <path d="M16 5.2a3 3 0 0 1 0 5.6" />
          <path d="M17.5 20c0-2.7-1-4.8-2.7-5.6" />
        </svg>
      )}
      {type === "cargo" && (
        <svg viewBox="0 0 24 24">
          <path d="M3 7h11v9H3z" />
          <path d="M14 10h4l3 3v3h-7z" />
          <circle cx="7" cy="18" r="1.8" />
          <circle cx="18" cy="18" r="1.8" />
        </svg>
      )}
      {type === "congestion" && (
        <svg viewBox="0 0 24 24">
          <path d="M12 3l9 16H3L12 3z" />
          <path d="M12 9v4" />
          <path d="M12 16.5v.01" />
        </svg>
      )}
    </span>
  );
}

function DateIcon() {
  return (
    <span className="rased-date-icon" aria-hidden="true">
      <svg viewBox="0 0 24 24" fill="none">
        <rect x="3" y="4.5" width="18" height="16" rx="2.5" />
        <path d="M8 2.75v3.5M16 2.75v3.5M3 9h18" />
        <path d="M7.2 13h.1M12 13h.1M16.8 13h.1M7.2 16.8h.1M12 16.8h.1M16.8 16.8h.1" />
      </svg>
    </span>
  );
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
  panelSegment,
  onPanelSegmentChange,
  passengerDirection = 1,
  onPassengerDirectionChange,
  cargoDirection = 3,
  onCargoDirectionChange,
}: Props) {
  const { lang } = useI18n();
  const isAr = lang === "ar";

  const scope = useMemo(() => {
    if (!selectedPortCd) return snapshots.filter((snapshot) => congestionFilterMatches(congestionFilter, snapshot));
    const hit = snapshots.filter((s) => s.portCd === selectedPortCd);
    return hit.length ? hit : snapshots;
  }, [snapshots, selectedPortCd, congestionFilter]);

  const roll = useMemo(() => {
    const passengers = scope.reduce((s, x) => s + x.passengers, 0);
    const trucks = scope.reduce((s, x) => s + x.trucks, 0);
    const dailyVehicles = passengers + trucks;
    const vehiclesPerHr = Math.round(dailyVehicles / 24);
    const congestedPorts = scope.filter(isCongestedSnapshot).length;
    return { vehicles: vehiclesPerHr, passengers, trucks, congestedPorts, portsCount: scope.length };
  }, [scope]);

  const portScoped = !!selectedPortCd;
  const activeFlow: FlowType =
    panelSegment === "truck_in" || panelSegment === "truck_out" ? "cargo" : "passengers";
  const activePassengerDirection: 1 | 2 = panelSegment === "car_out" ? 2 : passengerDirection;
  const activeCargoDirection: 3 | 4 = panelSegment === "truck_out" ? 4 : cargoDirection;
  const showFlowMovementFilter =
    portScoped &&
    !!onPanelSegmentChange &&
    !!onPassengerDirectionChange &&
    !!onCargoDirectionChange;

  const timeframes: Array<{ k: Timeframe; ar: string; en: string }> = [
    { k: "day", ar: "اليوم", en: "Day" },
    { k: "week", ar: "أسبوع", en: "Week" },
    { k: "month", ar: "شهر", en: "Month" },
  ];

  // Colors mirror the heatmap ramp + congestionColor() so the filter, the map
  // markers and the heat all read as one system.
  const congLevels: Array<{ k: CongestionFilter; ar: string; en: string; color: string }> = [
    { k: "all", ar: "الكل", en: "All", color: "#d0dae8" },
    { k: "severe", ar: "شديد", en: "Severe", color: "#EA3A4E" },
    { k: "high", ar: "عالٍ", en: "High", color: "#F4713A" },
    { k: "moderate", ar: "متوسط", en: "Moderate", color: "#F4B63C" },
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

  const selectPassengerFlow = () => {
    const next = activePassengerDirection;
    onPassengerDirectionChange?.(next);
    onPanelSegmentChange?.(passengerSegment(next));
  };

  const selectCargoFlow = () => {
    const next = activeCargoDirection;
    onCargoDirectionChange?.(next);
    onPanelSegmentChange?.(cargoSegment(next));
  };

  const selectPassengerMovement = (direction: 1 | 2) => {
    onPassengerDirectionChange?.(direction);
    onPanelSegmentChange?.(passengerSegment(direction));
  };

  const selectCargoMovement = (direction: 3 | 4) => {
    onCargoDirectionChange?.(direction);
    onPanelSegmentChange?.(cargoSegment(direction));
  };

  return (
    <div className="rased-kpi-bar" dir={isAr ? "rtl" : "ltr"}>
      <div className={`rased-kpi-bar-metrics ${portScoped ? "is-port-scoped" : ""}`}>
        <div
          className="rased-kpi-bar-item"
          title={
            isAr
              ? "حركة الساعة الواحدة بالمتوسط (إجمالي اليوم المتوقع ÷ 24)"
              : "Average traffic in one hour (today's predicted total ÷ 24)"
          }
        >
          <div className="rased-kpi-bar-copy">
            <div className="rased-kpi-bar-val">{formatCompact(roll.vehicles, lang)}</div>
            <div className="rased-kpi-bar-lbl">
              {portScoped
                ? (isAr ? "الحركة المتوقعة - لهذا المنفذ" : "Predicted traffic - this port")
                : (isAr ? "الحركة المتوقعة" : "Predicted traffic")}
            </div>
          </div>
          <KpiIcon type="traffic" />
        </div>

        <div className="rased-kpi-bar-sep" />

        <div
          className="rased-kpi-bar-item"
          title={isAr ? "إجمالي المسافرين المتوقع لليوم (قدوم + مغادرة)" : "Today's predicted passengers (Arrival + Departure)"}
        >
          <div className="rased-kpi-bar-copy">
            <div className="rased-kpi-bar-val">{formatCompact(roll.passengers, lang)}</div>
            <div className="rased-kpi-bar-lbl">
              {portScoped
                ? (isAr ? "الركاب اليوم - لهذا المنفذ" : "Passengers today - this port")
                : (isAr ? "الركاب اليوم" : "Passengers today")}
            </div>
          </div>
          <KpiIcon type="passengers" />
        </div>

        <div className="rased-kpi-bar-sep" />

        <div
          className="rased-kpi-bar-item"
          title={isAr ? "إجمالي الشحن المتوقع لليوم (استيراد + تصدير)" : "Today's predicted cargo (Import + Export)"}
        >
          <div className="rased-kpi-bar-copy">
            <div className="rased-kpi-bar-val">{formatCompact(roll.trucks, lang)}</div>
            <div className="rased-kpi-bar-lbl">
              {portScoped
                ? (isAr ? "الشحن اليوم - لهذا المنفذ" : "Cargo today - this port")
                : (isAr ? "الشحن اليوم" : "Cargo today")}
            </div>
          </div>
          <KpiIcon type="cargo" />
        </div>

        {!portScoped && (
          <>
            <div className="rased-kpi-bar-sep" />
            <div className="rased-kpi-bar-item">
              <div className="rased-kpi-bar-copy">
                <div className="rased-kpi-bar-val">
                  {formatNum(roll.congestedPorts, lang)}
                  <span className="rased-kpi-bar-val-suffix">/{roll.portsCount}</span>
                </div>
                <div className="rased-kpi-bar-lbl">{isAr ? "منافذ مزدحمة" : "Congested ports"}</div>
              </div>
              <KpiIcon type="congestion" />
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
              <span className="rased-date-input-box">
                <input
                  type="date"
                  className="rased-date-input"
                  value={rFrom}
                  onChange={(e) => setFrom(e.target.value)}
                />
                <DateIcon />
              </span>
            </label>
            <span className="rased-daterange-arrow">-</span>
            <label className="rased-daterange-field">
              <span className="rased-daterange-field-lbl">{isAr ? "إلى" : "To"}</span>
              <span className="rased-date-input-box">
                <input
                  type="date"
                  className="rased-date-input"
                  value={rTo}
                  onChange={(e) => setTo(e.target.value)}
                />
                <DateIcon />
              </span>
            </label>
            {dateRange && (
              <button
                type="button"
                className="rased-daterange-clear"
                onClick={clearRange}
                title={isAr ? "مسح" : "Clear"}
                aria-label={isAr ? "مسح" : "Clear"}
              >
                x
              </button>
            )}
          </div>
        </div>

        {showFlowMovementFilter && (
          <div className="rased-kpi-bar-filter rased-flow-movement-filter">
            <div className="rased-flow-filter-block">
              <span className="rased-kpi-bar-filter-lbl">
                {isAr ? "نوع التدفق" : "Flow type"}
              </span>
              <div className="rased-segment rased-flow-segment">
                <button
                  type="button"
                  className={`rased-segment-btn ${activeFlow === "passengers" ? "is-active" : ""}`}
                  onClick={selectPassengerFlow}
                >
                  {isAr ? "مسافرين" : "Passengers"}
                </button>
                <button
                  type="button"
                  className={`rased-segment-btn ${activeFlow === "cargo" ? "is-active" : ""}`}
                  onClick={selectCargoFlow}
                >
                  {isAr ? "شاحنات" : "Trucks"}
                </button>
              </div>
            </div>

            <div className="rased-flow-filter-block">
              <span className="rased-kpi-bar-filter-lbl">
                {isAr ? "نوع الحركة" : "Movement type"}
              </span>
              <div className="rased-segment rased-flow-segment">
                {activeFlow === "passengers" ? (
                  <>
                    <button
                      type="button"
                      className={`rased-segment-btn ${activePassengerDirection === 1 ? "is-active" : ""}`}
                      onClick={() => selectPassengerMovement(1)}
                    >
                      {isAr ? "قدوم" : "Arrival"}
                    </button>
                    <button
                      type="button"
                      className={`rased-segment-btn ${activePassengerDirection === 2 ? "is-active" : ""}`}
                      onClick={() => selectPassengerMovement(2)}
                    >
                      {isAr ? "مغادرة" : "Departure"}
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      className={`rased-segment-btn ${activeCargoDirection === 3 ? "is-active" : ""}`}
                      onClick={() => selectCargoMovement(3)}
                    >
                      {isAr ? "استيراد" : "Import"}
                    </button>
                    <button
                      type="button"
                      className={`rased-segment-btn ${activeCargoDirection === 4 ? "is-active" : ""}`}
                      onClick={() => selectCargoMovement(4)}
                    >
                      {isAr ? "تصدير" : "Export"}
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>
        )}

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
      </div>
    </div>
  );
}
