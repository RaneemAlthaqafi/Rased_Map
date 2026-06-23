"use client";

import { useEffect, useMemo, useState } from "react";
import type { PortSeed } from "../data/ports";
import type {
  CongestionFilter,
  DateRange,
  PanelSegment,
  PortTrafficSnapshot,
  Timeframe,
} from "../types";
import { usePortForecast } from "../hooks/usePortForecast";
import {
  directionKindForGroup,
  flowKindForGroup,
  trafficGroupFromSegment,
  trafficGroupLabel,
  type TrafficGroup,
} from "../lib/trafficFilters";
import { congestionText, formatNum } from "../lib/format";
import { ForecastMiniChart } from "./ForecastMiniChart";
import { HourlyForecastChart } from "./HourlyForecastChart";
import { QmoResourceTable } from "./QmoResourceTable";
import { UpcomingPeakAlerts } from "./UpcomingPeakAlerts";
import { InfluencingEventsPanel } from "./InfluencingEventsPanel";
import { RasedMap } from "./RasedMap";
import {
  fetchHourlyForecast,
  fetchQmoResourceBoard,
  fetchQmoResourceTable,
  type HourlyForecastPoint,
  type QmoResourceBoardResponse,
  type QmoResourceShiftCell,
  type QmoResourceTableResponse,
  type QmoResourceTableRow,
} from "@/lib/api/rased-api";

interface Props {
  port: PortSeed;
  ports: PortSeed[];
  snapshots: PortTrafficSnapshot[];
  timeframe: Timeframe;
  selectedDate: string;
  segment: PanelSegment;
  passengerDirection: 1 | 2;
  cargoDirection: 3 | 4;
  dateRange: DateRange | null;
  congestionFilter: CongestionFilter;
  shellTheme: "dark" | "light";
  lang: "ar" | "en";
  /** Day shown in the secondary chart (week/month) — owned by the page, kept
      separate from the global timeframe. */
  selectedDrilldownDate: string;
  onDrilldownDateChange: (date: string) => void;
  rightColumnCollapsed: boolean;
  onToggleRightColumn: () => void;
}

function dayDateLabel(date: string, lang: "ar" | "en"): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString(
    lang === "ar" ? "ar-SA-u-ca-gregory-nu-latn" : "en-US",
    { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" },
  );
}

/* ── Compact QMO readiness strip (left column header) ─────────────────────── */
const RESOURCE_SEGMENTS = [
  { key: "passports", labelAr: "جوازات", labelEn: "Passports", color: "#22d3c5" },
  { key: "vehicles", labelAr: "مركبات", labelEn: "Vehicles", color: "#2db7ff" },
  { key: "inspection", labelAr: "تفتيش", labelEn: "Inspection", color: "#f6c945" },
  { key: "cargo", labelAr: "شحن", labelEn: "Cargo", color: "#8b5cf6" },
] as const;

type ResourceSegmentKey = (typeof RESOURCE_SEGMENTS)[number]["key"];
type ResourceShiftStack = {
  shiftId: string;
  shiftName: string;
  shiftNameEn: string;
  timeRange: string;
  values: Record<ResourceSegmentKey, number>;
};

function emptyResourceValues(): Record<ResourceSegmentKey, number> {
  return { passports: 0, vehicles: 0, inspection: 0, cargo: 0 };
}

function tableLaneKind(row: QmoResourceTableRow): "passenger" | "cargo" | null {
  const key = (row.laneType ?? "").trim().toLowerCase();
  if (key.includes("cargo") || key.includes("truck") || key.includes("freight") || key.includes("شحن")) return "cargo";
  if (key.includes("passenger") || key.includes("car") || key.includes("ركاب")) return "passenger";
  return null;
}

function tableDirectionKind(row: QmoResourceTableRow): "arrival" | "departure" | null {
  const key = `${row.direction} ${row.directionAr}`.toLowerCase();
  if (key.includes("depart") || key.includes("out") || key.includes("export") || key.includes("مغادرة") || key.includes("تصدير")) return "departure";
  if (key.includes("arrival") || key.includes("in") || key.includes("import") || key.includes("قدوم") || key.includes("استيراد")) return "arrival";
  return null;
}

function resourceBucket(row: QmoResourceTableRow, flow: "passenger" | "cargo"): ResourceSegmentKey | null {
  const key = `${row.procedure} ${row.procedureAr} ${row.laneType ?? ""}`.toLowerCase();
  if (key.includes("passport") || key.includes("جواز")) return "passports";
  if (key.includes("registration") || key.includes("vehicle") || key.includes("مركب")) return "vehicles";
  if (key.includes("inspection") || key.includes("x-ray") || key.includes("xray") || key.includes("تفتيش") || key.includes("أشعة")) return "inspection";
  if (key.includes("clearance") || key.includes("sorting") || key.includes("tracking") || key.includes("sealing") || key.includes("فسح") || key.includes("فرز") || key.includes("تتبع")) {
    return flow === "cargo" ? "cargo" : "inspection";
  }
  if (key.includes("cargo") || key.includes("freight") || key.includes("شحن")) return "cargo";
  return null;
}

function cellResourceValue(cell: QmoResourceShiftCell, bucket: ResourceSegmentKey): number {
  const employees = cell.recommendedEmployees ?? cell.currentEmployees ?? 0;
  const lanes = cell.recommendedLanes ?? cell.currentLanes ?? 0;
  const primary = bucket === "vehicles" || bucket === "cargo" ? lanes : employees;
  return Math.max(0, Math.round(primary || employees || lanes || 0));
}

function buildDailyResourceStacks(table: QmoResourceTableResponse | null, activeGroup: TrafficGroup): ResourceShiftStack[] {
  if (!table?.hasQmoData) return [];
  const flow = flowKindForGroup(activeGroup);
  const direction = directionKindForGroup(activeGroup);
  const byShift = new Map<string, ResourceShiftStack>();

  table.rows.forEach((row) => {
    const laneKind = tableLaneKind(row);
    if (laneKind !== flow) return;
    const rowDirection = tableDirectionKind(row);
    if (rowDirection !== direction) return;
    const bucket = resourceBucket(row, flow);
    if (!bucket) return;

    row.shifts.forEach((cell) => {
      const value = cellResourceValue(cell, bucket);
      if (!value) return;
      const current = byShift.get(cell.shiftId) ?? {
        shiftId: cell.shiftId,
        shiftName: cell.shiftName,
        shiftNameEn: cell.shiftNameEn,
        timeRange: cell.timeRange,
        values: emptyResourceValues(),
      };
      current.values[bucket] += value;
      byShift.set(cell.shiftId, current);
    });
  });

  return Array.from(byShift.values()).sort((a, b) => Number(a.shiftId) - Number(b.shiftId));
}

function buildResourceStacks(tables: QmoResourceTableResponse[], activeGroup: TrafficGroup): ResourceShiftStack[] {
  const byShift = new Map<string, ResourceShiftStack>();

  tables.forEach((table) => {
    buildDailyResourceStacks(table, activeGroup).forEach((dailyShift) => {
      const current = byShift.get(dailyShift.shiftId) ?? {
        shiftId: dailyShift.shiftId,
        shiftName: dailyShift.shiftName,
        shiftNameEn: dailyShift.shiftNameEn,
        timeRange: dailyShift.timeRange,
        values: emptyResourceValues(),
      };
      RESOURCE_SEGMENTS.forEach((seg) => {
        current.values[seg.key] = Math.max(current.values[seg.key], dailyShift.values[seg.key] ?? 0);
      });
      byShift.set(dailyShift.shiftId, current);
    });
  });

  return Array.from(byShift.values()).sort((a, b) => Number(a.shiftId) - Number(b.shiftId));
}

function addUtcDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function datesBetween(from: string, to: string, maxDays = 31): string[] {
  if (!from) return [];
  const start = from <= to ? from : to;
  const end = from <= to ? to : from;
  const out: string[] = [];
  for (let cur = start; cur <= end && out.length < maxDays; cur = addUtcDays(cur, 1)) {
    out.push(cur);
  }
  return out;
}

function uniqueDates(dates: string[]): string[] {
  return Array.from(new Set(dates.filter(Boolean))).sort((a, b) => a.localeCompare(b));
}

function hourLabel(hour: number, lang: "ar" | "en"): string {
  const h = String(hour).padStart(2, "0");
  return lang === "ar" ? `${h}:00` : `${h}:00`;
}

function DayMapFilterTrend({
  portCd,
  date,
  activeGroup,
  snapshot,
  lang,
}: {
  portCd: number;
  date: string;
  activeGroup: TrafficGroup;
  snapshot: PortTrafficSnapshot | null;
  lang: "ar" | "en";
}) {
  const isAr = lang === "ar";
  const [rows, setRows] = useState<HourlyForecastPoint[] | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    fetchHourlyForecast({ port_cd: portCd, group: activeGroup, date })
      .then((items) => {
        if (!cancelled) setRows(items);
      })
      .catch(() => {
        if (!cancelled) setRows([]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [portCd, activeGroup, date]);

  const points = useMemo(() => {
    const byHour = new Map<number, number | null>();
    (rows ?? []).forEach((row) => byHour.set(row.hour, row.predicted));
    return Array.from({ length: 24 }, (_, hour) => {
      const value = byHour.has(hour) ? byHour.get(hour) : null;
      return { hour, value: typeof value === "number" ? Math.max(0, value) : null };
    });
  }, [rows]);

  const values = points.filter((point) => point.value != null) as Array<{ hour: number; value: number }>;
  const total = Math.round(values.reduce((sum, point) => sum + point.value, 0));
  const average = values.length > 0 ? Math.round(total / values.length) : 0;
  const peak = values.reduce<{ hour: number; value: number } | null>(
    (best, point) => (!best || point.value > best.value ? point : best),
    null,
  );
  const max = Math.max(1, ...values.map((point) => point.value));
  const min = Math.min(...values.map((point) => point.value), 0);
  const width = 420;
  const height = 74;
  const padX = 10;
  const padY = 9;
  const xy = (hour: number, value: number) => {
    const x = padX + (hour / 23) * (width - padX * 2);
    const y =
      height -
      padY -
      ((value - min) / Math.max(1, max - min)) * (height - padY * 2);
    return { x, y };
  };
  const linePoints = values.map((point) => {
    const { x, y } = xy(point.hour, point.value);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  }).join(" ");
  const areaPath = values.length > 0
    ? `M ${linePoints.split(" ")[0]} L ${linePoints} L ${xy(values[values.length - 1].hour, 0).x.toFixed(1)},${(height - padY).toFixed(1)} L ${xy(values[0].hour, 0).x.toFixed(1)},${(height - padY).toFixed(1)} Z`
    : "";
  const peakXY = peak ? xy(peak.hour, peak.value) : null;
  const unit = activeGroup <= 2
    ? (isAr ? "مسافر" : "passengers")
    : (isAr ? "شاحنة" : "trucks");
  const label = trafficGroupLabel(activeGroup, lang);

  if (loading) {
    return <div className="rased-dash-map-trend is-loading">{isAr ? "جارٍ تحميل حركة الفلتر…" : "Loading filtered movement…"}</div>;
  }

  if (values.length === 0) {
    return (
      <div className="rased-dash-map-trend is-empty">
        {isAr ? "لا توجد بيانات لحركة الفلتر الحالي" : "No data for the current movement filter"}
      </div>
    );
  }

  return (
    <div className="rased-dash-map-trend">
      <div className="rased-map-trend-copy">
        <span>{isAr ? "حركة الخريطة حسب الفلتر" : "Map movement by filter"}</span>
        <strong>{label}</strong>
        <small>{selectedSnapshotText(snapshot, lang)}</small>
      </div>
      <div className="rased-map-trend-chart" aria-label={`${label}: ${formatNum(total, lang)} ${unit}`}>
        <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" role="img" aria-hidden>
          <path className="rased-map-trend-area" d={areaPath} />
          <polyline className="rased-map-trend-line" points={linePoints} />
          {peakXY ? (
            <circle className="rased-map-trend-peak" cx={peakXY.x} cy={peakXY.y} r="4.2" />
          ) : null}
        </svg>
        <div className="rased-map-trend-axis">
          <span>00:00</span>
          <span>12:00</span>
          <span>23:00</span>
        </div>
      </div>
      <div className="rased-map-trend-stats">
        <span>
          <b>{isAr ? "الإجمالي" : "Total"}</b>
          <strong>{formatNum(total, lang)}</strong>
        </span>
        <span>
          <b>{isAr ? "الذروة" : "Peak"}</b>
          <strong>{peak ? `${hourLabel(peak.hour, lang)} · ${formatNum(Math.round(peak.value), lang)}` : "—"}</strong>
        </span>
        <span>
          <b>{isAr ? "متوسط الساعة" : "Hourly avg"}</b>
          <strong>{formatNum(average, lang)}</strong>
        </span>
      </div>
    </div>
  );
}

function selectedSnapshotText(snapshot: PortTrafficSnapshot | null, lang: "ar" | "en"): string {
  if (!snapshot) return lang === "ar" ? "لا توجد حالة ازدحام" : "No congestion state";
  return lang === "ar"
    ? `الازدحام: ${congestionText(snapshot.congestionLevel, lang)}`
    : `Congestion: ${congestionText(snapshot.congestionLevel, lang)}`;
}

function ResourceReadinessStrip({
  portCd,
  dates,
  lang,
  activeGroup,
}: {
  portCd: number;
  dates: string[];
  lang: "ar" | "en";
  activeGroup: TrafficGroup;
}) {
  const isAr = lang === "ar";
  const [board, setBoard] = useState<QmoResourceBoardResponse | null>(null);
  const [tables, setTables] = useState<QmoResourceTableResponse[]>([]);
  const [state, setState] = useState<"loading" | "ready" | "missing">("loading");
  const qmoDates = useMemo(() => uniqueDates(dates).slice(0, 31), [dates]);
  const qmoDatesKey = qmoDates.join("|");

  useEffect(() => {
    let cancelled = false;
    setState("loading");
    setBoard(null);
    setTables([]);
    if (!Number.isFinite(portCd)) { setState("missing"); return; }
    if (qmoDates.length === 0) { setState("missing"); return; }
    const primaryDate = qmoDates[qmoDates.length - 1];
    Promise.all([
      qmoDates.length === 1 ? fetchQmoResourceBoard({ port_cd: portCd, date: primaryDate }) : Promise.resolve(null),
      Promise.all(qmoDates.map((date) => fetchQmoResourceTable({ port_cd: portCd, date }))),
    ])
      .then(([b, fetchedTables]) => {
        if (cancelled) return;
        setBoard(b);
        setTables(fetchedTables);
        setState((b?.hasQmoData || fetchedTables.some((table) => table.hasQmoData)) ? "ready" : "missing");
      })
      .catch(() => { if (!cancelled) setState("missing"); });
    return () => { cancelled = true; };
  }, [portCd, qmoDates.length, qmoDatesKey]);

  if (state === "loading") {
    return <div className="rased-gmo-strip is-loading">{isAr ? "جارٍ تحميل الموارد…" : "Loading resources…"}</div>;
  }
  if (state === "missing") {
    return (
      <div className="rased-gmo-strip is-missing">
        {isAr ? "لا تتوفر بيانات موارد لهذا اليوم" : "No resource data for this day"}
      </div>
    );
  }

  const isRange = qmoDates.length > 1;
  const wait = !isRange && typeof board?.waitP90Min === "number" ? Math.round(board.waitP90Min) : null;
  const peakHour = !isRange && typeof board?.peakHour === "number" ? `${String(board.peakHour).padStart(2, "0")}:00` : null;
  const shifts = buildResourceStacks(tables, activeGroup);
  const totals = shifts.map((shift) =>
    RESOURCE_SEGMENTS.reduce((sum, seg) => sum + Math.max(0, Math.round(shift.values[seg.key] ?? 0)), 0),
  );
  const maxTotal = Math.max(1, ...totals);
  const totalResources = totals.reduce((sum, total) => sum + total, 0);
  const visibleSegments = RESOURCE_SEGMENTS.filter((seg) =>
    shifts.some((shift) => (shift.values[seg.key] ?? 0) > 0),
  );

  return (
    <div className="rased-gmo-strip">
      <div className="rased-gmo-chart-head">
        <div>
          <strong>{isAr ? "توزيع الموارد حسب المناوبة" : "Resource distribution by shift"}</strong>
          <span>
            {isRange
              ? (isAr ? "أعلى احتياج مقترح داخل النطاق" : "Peak recommended staffing in the range")
              : (isAr ? "الأرقام المقترحة لهذا المنفذ" : "Recommended staffing for this port")}
          </span>
        </div>
        <div className="rased-gmo-chart-chips">
          {totalResources > 0 ? (
            <span>{isAr ? "الإجمالي" : "Total"} <b>{formatNum(totalResources, lang)}</b></span>
          ) : null}
          {isRange ? (
            <span>{isAr ? "النطاق" : "Range"} <b>{isAr ? `${qmoDates.length} يوم` : `${qmoDates.length}d`}</b></span>
          ) : null}
          {peakHour ? <span>{isAr ? "الذروة" : "Peak"} <b>{peakHour}</b></span> : null}
          {wait != null ? <span>{isAr ? "انتظار" : "Wait"} <b>{isAr ? `${wait} د` : `${wait}m`}</b></span> : null}
        </div>
      </div>

      {shifts.length > 0 ? (
        <>
          <div className="rased-gmo-legend">
            {visibleSegments.map((seg) => (
              <span key={seg.key}>
                <i style={{ background: seg.color }} />
                {isAr ? seg.labelAr : seg.labelEn}
              </span>
            ))}
          </div>
          <div className="rased-gmo-stack-chart">
            {shifts.map((shift, index) => {
              const total = totals[index] ?? 0;
              const heightPct = Math.max(28, Math.round((total / maxTotal) * 100));
              return (
                <div
                  key={shift.shiftId || index}
                  className="rased-gmo-stack-column"
                  aria-label={`${isAr ? shift.shiftName : shift.shiftNameEn}: ${formatNum(total, lang)}`}
                >
                  <strong className="rased-gmo-stack-total">{formatNum(total, lang)}</strong>
                  <div className="rased-gmo-stack-bar" style={{ height: `${heightPct}%` }}>
                    {visibleSegments.map((seg) => {
                      const value = Math.max(0, Math.round(shift.values[seg.key] ?? 0));
                      if (!value) return null;
                      const label = isAr ? seg.labelAr : seg.labelEn;
                      return (
                        <span
                          key={seg.key}
                          className="rased-gmo-stack-seg"
                          title={`${label}: ${formatNum(value, lang)}`}
                          style={{ flexGrow: value, flexBasis: 0, minHeight: 18, background: seg.color }}
                        >
                          {formatNum(value, lang)}
                        </span>
                      );
                    })}
                  </div>
                  <span className="rased-gmo-stack-label">{isAr ? shift.shiftName : shift.shiftNameEn}</span>
                  <small>{shift.timeRange}</small>
                </div>
              );
            })}
          </div>
        </>
      ) : (
        <div className="rased-gmo-strip is-missing">
          {isAr ? "لا توجد مناوبات موارد كافية للرسم" : "No shift resources available to chart"}
        </div>
      )}
    </div>
  );
}

export function RasedDashboard({
  port,
  ports,
  snapshots,
  timeframe,
  selectedDate,
  segment,
  passengerDirection,
  cargoDirection,
  dateRange,
  congestionFilter,
  shellTheme,
  lang,
  selectedDrilldownDate,
  onDrilldownDateChange,
  rightColumnCollapsed,
  onToggleRightColumn,
}: Props) {
  void cargoDirection;
  const isAr = lang === "ar";
  const isDay = timeframe === "day";
  const portCdNum = parseInt(port.portCd, 10);
  const activeGroup = trafficGroupFromSegment(segment, passengerDirection) as TrafficGroup;
  const selectedSnapshot = snapshots.find((snapshot) => snapshot.portCd === port.portCd) ?? null;

  const { mergedSeries, windowSeries, chartEventsByDate, forecastLoading, hasPredictions } =
    usePortForecast({ port, timeframe, dateRange });

  // Windowed series for the main week/month chart (active flow only).
  const windowed = useMemo(() => {
    if (isDay) return [];
    return windowSeries(mergedSeries([activeGroup]));
  }, [isDay, windowSeries, mergedSeries, activeGroup]);

  // Event window for the right column — match the visible chart window so the
  // events listed are the ones that could explain the curve on screen.
  const eventWindow = useMemo(() => {
    if (isDay) return { date: selectedDate };
    if (windowed.length > 0) {
      return { dateFrom: windowed[0].date, dateTo: windowed[windowed.length - 1].date };
    }
    if (dateRange?.from) return { dateFrom: dateRange.from, dateTo: dateRange.to || dateRange.from };
    return { dateFrom: selectedDate, dateTo: selectedDate };
  }, [isDay, windowed, dateRange?.from, dateRange?.to, selectedDate]);

  const metric: "passengers" | "trucks" = activeGroup <= 2 ? "passengers" : "trucks";
  const contextLabel = `${dayDateLabel(isDay ? selectedDate : selectedDrilldownDate, lang)} · ${trafficGroupLabel(activeGroup, lang)}`;
  const dayContextLabel = `${dayDateLabel(selectedDate, lang)} · ${trafficGroupLabel(activeGroup, lang)}`;

  const collapseLabel = rightColumnCollapsed
    ? (isAr ? "إظهار التنبيهات والأحداث" : "Show alerts and events")
    : (isAr ? "إخفاء التنبيهات والأحداث" : "Hide alerts and events");

  const qmoDate = isDay ? selectedDate : selectedDrilldownDate;
  const qmoDates = useMemo(() => {
    if (isDay) return [selectedDate];
    if (dateRange?.from) return datesBetween(dateRange.from, dateRange.to || dateRange.from);
    if (windowed.length > 0) return windowed.map((point) => point.date);
    return [selectedDrilldownDate];
  }, [dateRange?.from, dateRange?.to, isDay, selectedDate, selectedDrilldownDate, windowed]);
  const noData = !forecastLoading && !hasPredictions;

  return (
    <div className={`rased-dashboard ${isAr ? "is-ar" : "is-en"}`} dir={isAr ? "rtl" : "ltr"}>
      {/* The grid itself is dir="ltr" so the columns stay PHYSICALLY fixed
          (Left=resources, Center=charts/map, Right=alerts/events) in both
          languages. Each column re-asserts its own text direction below so
          Arabic content still reads RTL inside its physical column. */}
      <div className={`rased-dashboard-grid ${rightColumnCollapsed ? "is-context-collapsed" : ""}`} dir="ltr">
        {/* LEFT — GMO / resources */}
        <aside className="rased-dash-gmo" dir={isAr ? "rtl" : "ltr"}>
          <div className="rased-dash-col-head">
            <h3>{isAr ? "موارد المنفذ" : "Port resources"}</h3>
            <span className="rased-dash-col-sub">{trafficGroupLabel(activeGroup, lang)}</span>
          </div>
          <ResourceReadinessStrip portCd={portCdNum} dates={qmoDates} lang={lang} activeGroup={activeGroup} />
          <div className="rased-dash-gmo-table">
            <QmoResourceTable
              portCd={portCdNum}
              selectedDate={qmoDate}
              activeGroup={activeGroup}
              autoShiftFilter={isDay}
              lang={lang}
            />
          </div>
        </aside>

        {/* CENTER — main graph + (map | secondary graph) */}
        <section className="rased-dash-center" dir={isAr ? "rtl" : "ltr"}>
          <div className="rased-dash-main">
            {noData ? (
              <div className="rased-dual-empty">
                {isAr ? "لا تتوفر توقعات يومية لهذا المنفذ" : "No daily predictions available for this port"}
              </div>
            ) : isDay ? (
              <HourlyForecastChart
                portCd={portCdNum}
                group={activeGroup}
                date={selectedDate}
                lang={lang}
                mode={shellTheme}
              />
            ) : forecastLoading ? (
              <div className="rased-dual-empty">{isAr ? "جارٍ التحميل…" : "Loading…"}</div>
            ) : windowed.length === 0 ? (
              <div className="rased-dual-empty">{isAr ? "لا توجد بيانات مرفوعة لهذا القسم" : "No uploaded data for this segment"}</div>
            ) : (
              <ForecastMiniChart
                series={windowed}
                lang={lang}
                metric={metric}
                period={timeframe === "month" ? "month" : "week"}
                eventsByDate={chartEventsByDate}
                mode={shellTheme}
                onPointClick={onDrilldownDateChange}
              />
            )}
          </div>

          <div className={`rased-dash-secondary ${isDay ? "is-map" : "is-chart"}`}>
            {isDay ? (
              <>
                <div className="rased-dash-map-context">
                  <span className="rased-dash-map-context-dot" aria-hidden />
                  <span>{dayContextLabel}</span>
                  <b>{isAr ? "الخريطة حسب الفلتر الحالي" : "Map follows current filter"}</b>
                </div>
                <div className="rased-dash-map-host">
                  <RasedMap
                    ports={ports}
                    snapshots={snapshots}
                    selectedPortCd={port.portCd}
                    onPortSelect={() => {}}
                    congestionFilter={congestionFilter}
                    themeOverride={shellTheme}
                    interactionMode="focus"
                    focusZoom={7.45}
                  />
                </div>
                <DayMapFilterTrend
                  portCd={portCdNum}
                  date={selectedDate}
                  activeGroup={activeGroup}
                  snapshot={selectedSnapshot}
                  lang={lang}
                />
              </>
            ) : (
              <>
                <div className="rased-dash-secondary-head">
                  <span className="rased-dash-secondary-eyebrow">
                    {isAr ? "تفصيل اليوم المحدد" : "Selected day detail"}
                  </span>
                  <span className="rased-dash-secondary-day">{contextLabel}</span>
                </div>
                <div className="rased-dash-secondary-chart">
                  <HourlyForecastChart
                    portCd={portCdNum}
                    group={activeGroup}
                    date={selectedDrilldownDate}
                    lang={lang}
                    mode={shellTheme}
                  />
                </div>
              </>
            )}
          </div>
        </section>

        {/* RIGHT — alerts (day) + influencing events (always) */}
        {!rightColumnCollapsed && (
          <aside className={`rased-dash-context ${isDay ? "is-day" : "is-range"}`} dir={isAr ? "rtl" : "ltr"}>
            {isDay && (
              <UpcomingPeakAlerts
                portCd={portCdNum}
                date={selectedDate}
                lang={lang}
                activeGroup={activeGroup}
                showDetailsAction={false}
                onInspectPeak={(d) => onDrilldownDateChange(d)}
              />
            )}
            <InfluencingEventsPanel
              portCd={portCdNum}
              lang={lang}
              date={eventWindow.date}
              dateFrom={eventWindow.dateFrom}
              dateTo={eventWindow.dateTo}
            />
          </aside>
        )}
      </div>
      <button
        type="button"
        className={`rased-dash-collapse-toggle ${rightColumnCollapsed ? "is-collapsed" : ""}`}
        onClick={onToggleRightColumn}
        aria-label={collapseLabel}
        title={collapseLabel}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
          {rightColumnCollapsed ? (
            <>
              <path d="M16 6l-6 6 6 6" />
              <path d="M21 6l-6 6 6 6" />
            </>
          ) : (
            <>
              <path d="M8 6l6 6-6 6" />
              <path d="M3 6l6 6-6 6" />
            </>
          )}
        </svg>
      </button>
    </div>
  );
}
