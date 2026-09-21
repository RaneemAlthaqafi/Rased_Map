"use client";
import { useDataVersion } from "../hooks/useDataVersion";

import { useEffect, useMemo, useRef, useState } from "react";
import { useI18n } from "@/lib/i18n/context";
import { fetchForecast, fetchQmoResourceBoard, type ForecastPoint } from "@/lib/api/rased-api";
import type {
  CongestionFilter,
  DateRange,
  PanelSegment,
  PortTrafficSnapshot,
  Timeframe,
} from "../types";
import type { PortSeed } from "../data/ports";
import {
  congestionFilterMatches,
  isCongestedSnapshot,
} from "../lib/congestion";
import { trafficGroupFromSegment, type TrafficGroup } from "../lib/trafficFilters";
import { formatCompact, formatNum } from "../lib/format";
import { PortNameWithFlag } from "../lib/portFlags";

interface Props {
  snapshots: PortTrafficSnapshot[];
  timeframe: Timeframe;
  onTimeframe: (t: Timeframe) => void;
  congestionFilter: CongestionFilter;
  onCongestion: (f: CongestionFilter) => void;
  dateRange: DateRange | null;
  onDateRange: (r: DateRange | null) => void;
  selectedPortCd?: string | null;
  selectedPort?: PortSeed | null;
  panelSegment?: PanelSegment;
  onPanelSegmentChange?: (s: PanelSegment) => void;
  passengerDirection?: 1 | 2;
  onPassengerDirectionChange?: (group: 1 | 2) => void;
  cargoDirection?: 3 | 4;
  onCargoDirectionChange?: (group: 3 | 4) => void;
}

type KpiIconType = "traffic" | "passengers" | "cargo" | "congestion" | "wait";
type FlowType = "passengers" | "cargo";
type KpiRoll = {
  vehicles: number;
  passengers: number;
  trucks: number;
  congestedPorts: number;
  portsCount: number;
  /** Per-group forecast totals (1..4) — null when only snapshot fallback data
      is available, so the cards never fake a directional split. */
  byGroup: Record<TrafficGroup, number> | null;
};

function todayKey(): string {
  return new Date().toISOString().slice(0, 10);
}

function parseDateKey(key: string): Date {
  return new Date(`${key}T00:00:00Z`);
}

function dateKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function addDays(key: string, days: number): string {
  const d = parseDateKey(key);
  d.setUTCDate(d.getUTCDate() + days);
  return dateKey(d);
}

function normalizeRange(from: string, to: string): DateRange {
  return from <= to ? { from, to } : { from: to, to: from };
}

function rangeForTimeframe(timeframe: Timeframe, dateRange: DateRange | null): DateRange {
  if (dateRange?.from) return normalizeRange(dateRange.from, dateRange.to || dateRange.from);
  const today = todayKey();
  if (timeframe === "day") return { from: today, to: today };
  if (timeframe === "week") return { from: today, to: addDays(today, 6) };
  return { from: today, to: addDays(today, 29) };
}

function inclusiveDays(range: DateRange): number {
  const start = parseDateKey(range.from).getTime();
  const end = parseDateKey(range.to).getTime();
  return Math.max(1, Math.round((end - start) / 86_400_000) + 1);
}

function openDateInput(input: HTMLInputElement | null): void {
  if (!input) return;
  input.focus({ preventScroll: true });
  try {
    if (typeof input.showPicker === "function") input.showPicker();
  } catch {
    // Some browsers only allow showPicker from specific gestures. Focus still
    // keeps the native date control reachable.
  }
}

function compactKpiParts(value: number, lang: "ar" | "en"): { number: string; unit?: string } {
  if (!Number.isFinite(value)) return { number: "—" };
  if (lang !== "ar") return { number: formatCompact(value, lang) };

  const abs = Math.abs(value);
  if (abs >= 1_000_000) {
    const n = value / 1_000_000;
    return {
      number: new Intl.NumberFormat("en-US", { maximumFractionDigits: n >= 10 ? 0 : 1 }).format(n),
      unit: "مليون",
    };
  }

  if (abs >= 1_000) {
    const n = value / 1_000;
    return {
      number: new Intl.NumberFormat("en-US", { maximumFractionDigits: n >= 10 ? 0 : 1 }).format(n),
      unit: "ألف",
    };
  }

  return { number: formatNum(value, lang) };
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
      {type === "wait" && (
        <svg viewBox="0 0 24 24">
          <circle cx="12" cy="12" r="8.5" />
          <path d="M12 7.5V12l3 2" />
        </svg>
      )}
    </span>
  );
}

function KpiValue({ value, lang }: { value: number; lang: "ar" | "en" }) {
  const parts = compactKpiParts(value, lang);
  return (
    <div className="rased-kpi-bar-val" dir={lang === "ar" ? "rtl" : "ltr"}>
      <span className="rased-kpi-bar-val-num" dir="ltr">{parts.number}</span>
      {parts.unit ? <span className="rased-kpi-bar-val-unit">{parts.unit}</span> : null}
    </div>
  );
}

function DateIcon({ label }: { label: string }) {
  return (
    <button
      type="button"
      className="rased-date-icon"
      aria-label={label}
      onClick={(event) => {
        const input = event.currentTarget.parentElement?.querySelector("input") ?? null;
        openDateInput(input);
      }}
    >
      <svg viewBox="0 0 24 24" fill="none">
        <rect x="3" y="4.5" width="18" height="16" rx="2.5" />
        <path d="M8 2.75v3.5M16 2.75v3.5M3 9h18" />
        <path d="M7.2 13h.1M12 13h.1M16.8 13h.1M7.2 16.8h.1M12 16.8h.1M16.8 16.8h.1" />
      </svg>
    </button>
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
  selectedPort,
  panelSegment,
  onPanelSegmentChange,
  passengerDirection = 1,
  onPassengerDirectionChange,
  cargoDirection = 3,
  onCargoDirectionChange,
}: Props) {
  const dataVersion = useDataVersion();
  const { lang } = useI18n();
  const isAr = lang === "ar";

  const scope = useMemo(() => {
    if (!selectedPortCd) return snapshots.filter((snapshot) => congestionFilterMatches(congestionFilter, snapshot));
    const hit = snapshots.filter((s) => s.portCd === selectedPortCd);
    return hit.length ? hit : snapshots;
  }, [snapshots, selectedPortCd, congestionFilter]);

  const kpiRange = useMemo(
    () => rangeForTimeframe(timeframe, dateRange),
    [dateRange, timeframe],
  );
  const [kpiForecastRows, setKpiForecastRows] = useState<ForecastPoint[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    const portCd = selectedPortCd ? Number.parseInt(selectedPortCd, 10) : undefined;

    if (selectedPortCd && !Number.isFinite(portCd)) {
      setKpiForecastRows([]);
      return;
    }

    fetchForecast({
      port_cd: portCd,
      date_from: kpiRange.from,
      date_to: kpiRange.to,
    })
      .then((rows) => {
        if (!cancelled) setKpiForecastRows(rows);
      })
      .catch(() => {
        if (!cancelled) setKpiForecastRows(null);
      });

    return () => {
      cancelled = true;
    };
  }, [kpiRange.from, kpiRange.to, selectedPortCd, dataVersion]);

  const roll = useMemo<KpiRoll>(() => {
    const passengers = scope.reduce((s, x) => s + x.passengers, 0);
    const trucks = scope.reduce((s, x) => s + x.trucks, 0);
    const dailyVehicles = passengers + trucks;
    const vehiclesPerHr = Math.round(dailyVehicles / 24);
    const congestedPorts = scope.filter(isCongestedSnapshot).length;
    const fallback: KpiRoll = {
      vehicles: vehiclesPerHr,
      passengers,
      trucks,
      congestedPorts,
      portsCount: scope.length,
      byGroup: null,
    };

    if (kpiForecastRows === null) return fallback;

    const allowedPorts = new Set(scope.map((snapshot) => Number.parseInt(snapshot.portCd, 10)));
    const byGroup: Record<TrafficGroup, number> = { 1: 0, 2: 0, 3: 0, 4: 0 };
    let matchedRows = 0;

    kpiForecastRows.forEach((row) => {
      if (!allowedPorts.has(row.port_cd)) return;
      const value = row.predicted ?? row.actual ?? 0;
      if (!Number.isFinite(value)) return;
      matchedRows += 1;

      if (row.group === 1 || row.group === 2 || row.group === 3 || row.group === 4) {
        byGroup[row.group as TrafficGroup] += value;
      }
    });

    if (matchedRows === 0) return fallback;

    const days = inclusiveDays(kpiRange);
    const forecastPassengers = byGroup[1] + byGroup[2];
    const forecastTrucks = byGroup[3] + byGroup[4];
    const totalMovement = forecastPassengers + forecastTrucks;
    if (totalMovement <= 0) return fallback;

    const forecastVehiclesPerHr = Math.round(totalMovement / Math.max(1, days * 24));

    return {
      vehicles: forecastVehiclesPerHr,
      passengers: Math.round(forecastPassengers),
      trucks: Math.round(forecastTrucks),
      // Forecast rows give volume, not operational congestion state. Keep this
      // KPI tied to the same filtered port state that drives the map so it
      // cannot show 0 while the map has high/severe ports.
      congestedPorts: fallback.congestedPorts,
      portsCount: scope.length,
      byGroup: {
        1: Math.round(byGroup[1]),
        2: Math.round(byGroup[2]),
        3: Math.round(byGroup[3]),
        4: Math.round(byGroup[4]),
      },
    };
  }, [kpiForecastRows, kpiRange, scope]);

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
  const periodLabelAr = dateRange ? "للنطاق" : timeframe === "day" ? "اليوم" : timeframe === "week" ? "هذا الأسبوع" : "هذا الشهر";
  const periodLabelEn = dateRange ? "selected range" : timeframe === "day" ? "today" : timeframe === "week" ? "this week" : "this month";

  // Movement-aware KPI scope: inside a port, the cards follow the flow /
  // movement filters so the numbers always describe what the operator picked.
  // Without per-group forecast rows the split is unknown, so the cards keep
  // the honest aggregate labels instead of faking a directional value.
  const activeGroup: TrafficGroup = trafficGroupFromSegment(panelSegment ?? "general", activePassengerDirection);
  const directional = portScoped && roll.byGroup != null;
  const movementShort = (group: TrafficGroup): string => {
    if (isAr) return group === 1 ? "قدوم" : group === 2 ? "مغادرة" : group === 3 ? "وارد" : "صادر";
    return group === 1 ? "Arrival" : group === 2 ? "Departure" : group === 3 ? "Import" : "Export";
  };
  const rangeDays = inclusiveDays(kpiRange);
  const vehiclesValue = directional
    ? Math.round((roll.byGroup as Record<TrafficGroup, number>)[activeGroup] / Math.max(1, rangeDays * 24))
    : roll.vehicles;
  const passengersValue = directional
    ? (roll.byGroup as Record<TrafficGroup, number>)[activePassengerDirection]
    : roll.passengers;
  const cargoValue = directional
    ? (roll.byGroup as Record<TrafficGroup, number>)[activeCargoDirection]
    : roll.trucks;

  const trafficLabel = portScoped
    ? (directional
        ? (isAr
            ? `الحركة المتوقعة في الساعة · ${movementShort(activeGroup)}`
            : `Expected movement / hour · ${movementShort(activeGroup)}`)
        : (isAr ? "الحركة المتوقعة في الساعة - لهذا المنفذ" : "Predicted hourly traffic - this port"))
    : (isAr ? "الحركة المتوقعة في الساعة" : "Predicted hourly traffic");
  const passengersLabel = portScoped
    ? (directional
        ? (isAr
            ? `${activePassengerDirection === 1 ? "قدوم" : "مغادرة"} المسافرين ${periodLabelAr}`
            : `Passenger ${activePassengerDirection === 1 ? "arrivals" : "departures"} ${periodLabelEn}`)
        : (isAr ? `الركاب ${periodLabelAr} - لهذا المنفذ` : `Passengers ${periodLabelEn} - this port`))
    : (isAr ? `الركاب ${periodLabelAr}` : `Passengers ${periodLabelEn}`);
  const cargoLabel = portScoped
    ? (directional
        ? (isAr
            ? `${activeCargoDirection === 3 ? "وارد" : "صادر"} الشحن ${periodLabelAr}`
            : `Cargo ${activeCargoDirection === 3 ? "imports" : "exports"} ${periodLabelEn}`)
        : (isAr ? `الشحن ${periodLabelAr} - لهذا المنفذ` : `Cargo ${periodLabelEn} - this port`))
    : (isAr ? `الشحن ${periodLabelAr}` : `Cargo ${periodLabelEn}`);

  const trafficTitle = directional
    ? (isAr
        ? `متوسط الحركة المتوقعة في الساعة ${periodLabelAr} · ${movementShort(activeGroup)}`
        : `Expected hourly movement for ${periodLabelEn} · ${movementShort(activeGroup)}`)
    : (isAr
        ? `متوسط الحركة في الساعة ${periodLabelAr}`
        : `Average hourly traffic for ${periodLabelEn}`);
  const passengerTitle = directional
    ? (isAr
        ? `إجمالي المسافرين المتوقع ${periodLabelAr} · ${movementShort(activePassengerDirection)}`
        : `Expected passengers for ${periodLabelEn} · ${movementShort(activePassengerDirection)}`)
    : (isAr
        ? `إجمالي المسافرين المتوقع ${periodLabelAr} (قدوم + مغادرة)`
        : `Expected passengers for ${periodLabelEn} (Arrival + Departure)`);
  const cargoTitle = directional
    ? (isAr
        ? `إجمالي الشحن المتوقع ${periodLabelAr} · ${movementShort(activeCargoDirection)}`
        : `Expected cargo for ${periodLabelEn} · ${movementShort(activeCargoDirection)}`)
    : (isAr
        ? `إجمالي الشحن المتوقع ${periodLabelAr} (وارد + صادر)`
        : `Expected cargo for ${periodLabelEn} (Import + Export)`);

  // "Current waiting time" — today's P90 wait from the QMO resource board.
  // Port-scoped only; hidden entirely when the port has no QMO coverage.
  const [waitP90Min, setWaitP90Min] = useState<number | null>(null);
  useEffect(() => {
    if (!selectedPortCd) {
      setWaitP90Min(null);
      return;
    }
    const portCdNum = Number.parseInt(selectedPortCd, 10);
    if (!Number.isFinite(portCdNum)) {
      setWaitP90Min(null);
      return;
    }
    let cancelled = false;
    fetchQmoResourceBoard({ port_cd: portCdNum, date: todayKey() })
      .then((board) => {
        if (cancelled) return;
        const wait = board.hasQmoData && typeof board.waitP90Min === "number"
          ? Math.max(0, Math.round(board.waitP90Min))
          : null;
        setWaitP90Min(wait);
      })
      .catch(() => {
        if (!cancelled) setWaitP90Min(null);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedPortCd]);
  const showWaitKpi = portScoped && waitP90Min != null;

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

  const defaultRangeDate = todayKey();
  const rFrom = dateRange?.from ?? defaultRangeDate;
  const rTo = dateRange?.to ?? dateRange?.from ?? defaultRangeDate;

  // Draft + debounce: typing a date in the native input fires a change per
  // keystroke (with bogus intermediate years). The drafts keep the inputs
  // responsive while the dashboard-wide range commit waits for a settled value.
  const [draftFrom, setDraftFrom] = useState(rFrom);
  const [draftTo, setDraftTo] = useState(rTo);
  const rangeCommitTimer = useRef<number | null>(null);
  useEffect(() => {
    setDraftFrom(rFrom);
    setDraftTo(rTo);
  }, [rFrom, rTo]);
  useEffect(() => () => {
    if (rangeCommitTimer.current != null) window.clearTimeout(rangeCommitTimer.current);
  }, []);

  const scheduleRangeCommit = (from: string, to: string, edited: "from" | "to") => {
    if (rangeCommitTimer.current != null) window.clearTimeout(rangeCommitTimer.current);
    rangeCommitTimer.current = window.setTimeout(() => {
      rangeCommitTimer.current = null;
      if (edited === "from") {
        const effectiveTo = to || from;
        onDateRange(from ? normalizeRange(from, effectiveTo) : null);
      } else {
        const effectiveFrom = from || to;
        onDateRange(to ? normalizeRange(effectiveFrom, to) : null);
      }
    }, 350);
  };

  const clearRange = () => {
    if (rangeCommitTimer.current != null) {
      window.clearTimeout(rangeCommitTimer.current);
      rangeCommitTimer.current = null;
    }
    setDraftFrom(defaultRangeDate);
    setDraftTo(defaultRangeDate);
    onDateRange(null);
  };
  const setFrom = (v: string) => {
    setDraftFrom(v);
    scheduleRangeCommit(v, draftTo, "from");
  };
  const setTo = (v: string) => {
    setDraftTo(v);
    scheduleRangeCommit(draftFrom, v, "to");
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
      <div className={`rased-kpi-bar-metrics ${portScoped ? "is-port-scoped" : ""} ${showWaitKpi ? "has-wait" : ""}`}>
        <div
          className="rased-kpi-bar-item"
          title={trafficTitle}
        >
          <div className="rased-kpi-bar-copy">
            <KpiValue value={vehiclesValue} lang={lang} />
            <div className="rased-kpi-bar-lbl">{trafficLabel}</div>
          </div>
          <KpiIcon type="traffic" />
        </div>

        <div className="rased-kpi-bar-sep" />

        <div
          className="rased-kpi-bar-item"
          title={passengerTitle}
        >
          <div className="rased-kpi-bar-copy">
            <KpiValue value={passengersValue} lang={lang} />
            <div className="rased-kpi-bar-lbl">{passengersLabel}</div>
          </div>
          <KpiIcon type="passengers" />
        </div>

        <div className="rased-kpi-bar-sep" />

        <div
          className="rased-kpi-bar-item"
          title={cargoTitle}
        >
          <div className="rased-kpi-bar-copy">
            <KpiValue value={cargoValue} lang={lang} />
            <div className="rased-kpi-bar-lbl">{cargoLabel}</div>
          </div>
          <KpiIcon type="cargo" />
        </div>

        {showWaitKpi && (
          <>
            <div className="rased-kpi-bar-sep" />
            <div
              className="rased-kpi-bar-item"
              title={
                isAr
                  ? "وقت انتظار 90% من الحركة اليوم حسب بيانات الموارد"
                  : "Today's P90 waiting time from QMO resource data"
              }
            >
              <div className="rased-kpi-bar-copy">
                <div className="rased-kpi-bar-val" dir={isAr ? "rtl" : "ltr"}>
                  <span className="rased-kpi-bar-val-num" dir="ltr">{formatNum(waitP90Min ?? 0, lang)}</span>
                  <span className="rased-kpi-bar-val-unit">{isAr ? "دقيقة" : "min"}</span>
                </div>
                <div className="rased-kpi-bar-lbl">
                  {isAr ? "وقت الانتظار الحالي" : "Current waiting time"}
                </div>
              </div>
              <KpiIcon type="wait" />
            </div>
          </>
        )}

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
        {selectedPort ? (
          <div className="rased-kpi-port-context">
            <span className="rased-kpi-port-eyebrow">
              {isAr ? `منفذ #${selectedPort.portCd}` : `Port #${selectedPort.portCd}`}
              <span>{isAr ? selectedPort.regionHint : selectedPort.regionHintEn}</span>
            </span>
            <strong className="rased-kpi-port-name">
              <PortNameWithFlag port={selectedPort} lang={lang} />
            </strong>
          </div>
        ) : null}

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
          <span className="rased-kpi-bar-filter-lbl rased-daterange-title">
            <span>{isAr ? "نطاق التاريخ" : "Date range"}</span>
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
          </span>
          <div className="rased-daterange">
            <label className="rased-daterange-field">
              <span className="rased-daterange-field-lbl">{isAr ? "من" : "From"}</span>
              <span className="rased-date-input-box">
                <input
                  type="date"
                  className="rased-date-input"
                  value={draftFrom}
                  onClick={(event) => openDateInput(event.currentTarget)}
                  onChange={(e) => setFrom(e.target.value)}
                />
                <DateIcon label={isAr ? "فتح تقويم تاريخ البداية" : "Open start date calendar"} />
              </span>
            </label>
            <span className="rased-daterange-arrow">-</span>
            <label className="rased-daterange-field">
              <span className="rased-daterange-field-lbl">{isAr ? "إلى" : "To"}</span>
              <span className="rased-date-input-box">
                <input
                  type="date"
                  className="rased-date-input"
                  value={draftTo}
                  onClick={(event) => openDateInput(event.currentTarget)}
                  onChange={(e) => setTo(e.target.value)}
                />
                <DateIcon label={isAr ? "فتح تقويم تاريخ النهاية" : "Open end date calendar"} />
              </span>
            </label>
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
                      {isAr ? "وارد" : "Import"}
                    </button>
                    <button
                      type="button"
                      className={`rased-segment-btn ${activeCargoDirection === 4 ? "is-active" : ""}`}
                      onClick={() => selectCargoMovement(4)}
                    >
                      {isAr ? "صادر" : "Export"}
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
