"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent, KeyboardEvent as ReactKeyboardEvent } from "react";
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
import { currentShiftIdForDate } from "../lib/qmoShifts";
import { formatNum } from "../lib/format";
import { ForecastMiniChart } from "./ForecastMiniChart";
import { HourlyForecastChart } from "./HourlyForecastChart";
import { QmoResourceTable } from "./QmoResourceTable";
import { UpcomingPeakAlerts } from "./UpcomingPeakAlerts";
import { InfluencingEventsPanel, type DashboardEventFilter } from "./InfluencingEventsPanel";
import { RasedMap } from "./RasedMap";
import {
  fetchQmoResourceBoard,
  fetchQmoResourceTable,
  fetchQmoManualResources,
  saveQmoManualResources,
  type QmoManualResourceOverride,
  type QmoManualResourceValues,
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
const KHAFJI_PORT_CD = 44;
const MANUAL_RESOURCE_ENTRY_ENABLED =
  process.env.NODE_ENV !== "production" ||
  process.env.NEXT_PUBLIC_RASED_ENABLE_MANUAL_QMO === "1" ||
  (process.env.NEXT_PUBLIC_RASED_IMAGE_TAG ?? "").toLowerCase().includes("staging") ||
  (process.env.NEXT_PUBLIC_RASED_BASE_PATH ?? "").replace(/\/+$/, "") === "/staging";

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

function applyManualResourceOverrides(
  shifts: ResourceShiftStack[],
  overrides: QmoManualResourceOverride[],
): ResourceShiftStack[] {
  if (overrides.length === 0) return shifts;
  const byShift = new Map(overrides.map((override) => [override.shift_id, override.resources]));
  return shifts.map((shift) => {
    const resources = byShift.get(shift.shiftId);
    if (!resources) return shift;
    return {
      ...shift,
      values: {
        passports: resources.passports,
        vehicles: resources.vehicles,
        inspection: resources.inspection,
        cargo: resources.cargo,
      },
    };
  });
}

function mergeManualOverride(
  overrides: QmoManualResourceOverride[],
  next: QmoManualResourceOverride,
): QmoManualResourceOverride[] {
  const map = new Map(overrides.map((override) => [override.shift_id, override]));
  map.set(next.shift_id, next);
  return Array.from(map.values()).sort((a, b) => Number(a.shift_id) - Number(b.shift_id));
}

/**
 * Chart plot height derived from the viewport so both stacked center cards
 * fit the column without scrolling on the common operator screens:
 * 1080p → ~300px each, 900p → ~245px, floor 230 keeps axes readable,
 * cap 340 stops charts from ballooning on control-room walls.
 */
function chartHeightForViewport(viewportH: number): number {
  return Math.max(230, Math.min(340, Math.round((viewportH - 470) / 2)));
}

function useChartHeight(): number {
  const [height, setHeight] = useState(() =>
    typeof window === "undefined" ? 300 : chartHeightForViewport(window.innerHeight),
  );
  useEffect(() => {
    const update = () => setHeight(chartHeightForViewport(window.innerHeight));
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);
  return height;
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

async function fetchQmoTablesLimited(portCd: number, dates: string[], limit = 4): Promise<QmoResourceTableResponse[]> {
  const results: QmoResourceTableResponse[] = new Array(dates.length);
  let nextIndex = 0;
  const workers = Array.from({ length: Math.min(limit, dates.length) }, async () => {
    while (nextIndex < dates.length) {
      const index = nextIndex;
      nextIndex += 1;
      results[index] = await fetchQmoResourceTable({ port_cd: portCd, date: dates[index] });
    }
  });
  await Promise.all(workers);
  return results.filter(Boolean);
}

const MANUAL_RESOURCE_FIELDS: Array<{
  key: ResourceSegmentKey;
  labelAr: string;
  labelEn: string;
}> = [
  { key: "passports", labelAr: "جوازات", labelEn: "Passports" },
  { key: "vehicles", labelAr: "مركبات", labelEn: "Vehicles" },
  { key: "inspection", labelAr: "تفتيش", labelEn: "Inspection" },
  { key: "cargo", labelAr: "شحن", labelEn: "Cargo" },
];

function ManualResourcesModal({
  portCd,
  date,
  shifts,
  selectedShiftId,
  lang,
  onClose,
  onSaved,
}: {
  portCd: number;
  date: string;
  shifts: ResourceShiftStack[];
  selectedShiftId: string | null;
  lang: "ar" | "en";
  onClose: () => void;
  onSaved: (override: QmoManualResourceOverride) => void;
}) {
  const isAr = lang === "ar";
  const defaultShift = shifts.find((shift) => shift.shiftId === selectedShiftId) ?? shifts[0];
  const [shiftId, setShiftId] = useState(defaultShift?.shiftId ?? "1");
  const [values, setValues] = useState<Record<ResourceSegmentKey, string>>(() => ({
    passports: String(defaultShift?.values.passports ?? 0),
    vehicles: String(defaultShift?.values.vehicles ?? 0),
    inspection: String(defaultShift?.values.inspection ?? 0),
    cargo: String(defaultShift?.values.cargo ?? 0),
  }));
  const [notes, setNotes] = useState("");
  const [errors, setErrors] = useState<Partial<Record<ResourceSegmentKey, string>>>({});
  const [status, setStatus] = useState<"idle" | "saving" | "success" | "error">("idle");
  const [message, setMessage] = useState("");
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const firstInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const id = window.setTimeout(() => firstInputRef.current?.focus(), 0);
    return () => window.clearTimeout(id);
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && status !== "saving") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, status]);

  const selectedShift = shifts.find((shift) => shift.shiftId === shiftId) ?? defaultShift;

  function validate(): QmoManualResourceValues | null {
    const nextErrors: Partial<Record<ResourceSegmentKey, string>> = {};
    const parsed = {} as QmoManualResourceValues;
    for (const field of MANUAL_RESOURCE_FIELDS) {
      const raw = values[field.key]?.trim() ?? "";
      if (!raw) {
        nextErrors[field.key] = isAr ? "هذا الحقل مطلوب" : "This field is required";
        continue;
      }
      const num = Number(raw);
      if (!Number.isFinite(num) || !Number.isInteger(num)) {
        nextErrors[field.key] = isAr ? "الرجاء إدخال رقم صحيح" : "Enter a valid whole number";
        continue;
      }
      if (num < 0) {
        nextErrors[field.key] = isAr ? "لا يمكن أن يكون الرقم أقل من صفر" : "Value cannot be below zero";
        continue;
      }
      if (num > 500) {
        nextErrors[field.key] = isAr ? "الرقم المدخل أكبر من الحد المتوقع" : "Value is above the expected limit";
        continue;
      }
      parsed[field.key] = num;
    }
    setErrors(nextErrors);
    return Object.keys(nextErrors).length === 0 ? parsed : null;
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const resources = validate();
    if (!resources) return;
    setStatus("saving");
    setMessage("");
    try {
      const response = await saveQmoManualResources({
        port_cd: portCd,
        date,
        shift_id: shiftId,
        resources,
        notes: notes.trim() || null,
      });
      setStatus("success");
      setMessage(response.message || (isAr ? "تم تحديث توزيع الموارد بنجاح" : "Resource distribution updated"));
      onSaved(response.override);
      window.setTimeout(onClose, 700);
    } catch (error) {
      setStatus("error");
      setMessage(error instanceof Error ? error.message : (isAr ? "تعذر حفظ التحديث" : "Could not save the update"));
    }
  }

  function handleTrapFocus(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (event.key !== "Tab" || !dialogRef.current) return;
    const focusable = Array.from(
      dialogRef.current.querySelectorAll<HTMLElement>("button, input, textarea, select, [tabindex]:not([tabindex='-1'])"),
    ).filter((element) => !element.hasAttribute("disabled"));
    if (focusable.length === 0) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  return (
    <div className="rased-manual-resource-backdrop" onMouseDown={onClose}>
      <div
        ref={dialogRef}
        className="rased-manual-resource-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="manual-resource-title"
        dir={isAr ? "rtl" : "ltr"}
        tabIndex={-1}
        onMouseDown={(event) => event.stopPropagation()}
        onKeyDown={handleTrapFocus}
      >
        <button
          type="button"
          className="rased-manual-resource-close"
          onClick={onClose}
          disabled={status === "saving"}
          aria-label={isAr ? "إغلاق" : "Close"}
        >
          ×
        </button>
        <form onSubmit={handleSubmit}>
          <header className="rased-manual-resource-header">
            <span>{isAr ? "منفذ الخفجي فقط" : "Al-Khafji only"}</span>
            <h3 id="manual-resource-title">{isAr ? "إضافة الموارد يدويًا" : "Manual resource entry"}</h3>
            <p>
              {isAr
                ? "أدخل الأرقام الحالية للموارد وسيتم تحديث توزيع الموارد تلقائيًا."
                : "Enter the current resource numbers and the distribution will update automatically."}
            </p>
          </header>

          <label className="rased-manual-resource-field is-wide">
            <span>{isAr ? "المناوبة" : "Shift"}</span>
            <select value={shiftId} onChange={(event) => setShiftId(event.target.value)} disabled={status === "saving"}>
              {shifts.map((shift) => (
                <option key={shift.shiftId} value={shift.shiftId}>
                  {isAr ? shift.shiftName : shift.shiftNameEn} · {shift.timeRange}
                </option>
              ))}
            </select>
          </label>

          <div className="rased-manual-resource-grid">
            {MANUAL_RESOURCE_FIELDS.map((field, index) => (
              <label key={field.key} className="rased-manual-resource-field">
                <span>{isAr ? field.labelAr : field.labelEn}</span>
                <input
                  ref={index === 0 ? firstInputRef : undefined}
                  type="number"
                  inputMode="numeric"
                  min={0}
                  max={500}
                  step={1}
                  dir="ltr"
                  value={values[field.key]}
                  disabled={status === "saving"}
                  onChange={(event) => {
                    const next = event.target.value;
                    setValues((current) => ({ ...current, [field.key]: next }));
                    if (errors[field.key]) {
                      setErrors((current) => ({ ...current, [field.key]: undefined }));
                    }
                  }}
                />
                {errors[field.key] ? <small role="alert">{errors[field.key]}</small> : null}
              </label>
            ))}
          </div>

          <label className="rased-manual-resource-field is-wide">
            <span>{isAr ? "ملاحظة اختيارية" : "Optional note"}</span>
            <textarea
              value={notes}
              maxLength={500}
              disabled={status === "saving"}
              placeholder={isAr ? "مثال: تعديل يدوي حسب الوضع الحالي" : "Example: manual update based on current status"}
              onChange={(event) => setNotes(event.target.value)}
            />
          </label>

          {message ? (
            <div className={`rased-manual-resource-message is-${status}`} role={status === "error" ? "alert" : "status"}>
              {message}
            </div>
          ) : null}

          <footer className="rased-manual-resource-actions">
            <button type="button" className="is-secondary" onClick={onClose} disabled={status === "saving"}>
              {isAr ? "إلغاء" : "Cancel"}
            </button>
            <button type="submit" className="is-primary" disabled={status === "saving" || !selectedShift}>
              {status === "saving"
                ? (isAr ? "جارٍ الحفظ..." : "Saving...")
                : (isAr ? "حفظ وتحديث التوزيع" : "Save and update")}
            </button>
          </footer>
        </form>
      </div>
    </div>
  );
}

function ResourceReadinessStrip({
  portCd,
  dates,
  lang,
  activeGroup,
  selectedShiftId,
  onShiftSelect,
}: {
  portCd: number;
  dates: string[];
  lang: "ar" | "en";
  activeGroup: TrafficGroup;
  selectedShiftId: string | null;
  onShiftSelect: (shiftId: string | null) => void;
}) {
  const isAr = lang === "ar";
  const [board, setBoard] = useState<QmoResourceBoardResponse | null>(null);
  const [tables, setTables] = useState<QmoResourceTableResponse[]>([]);
  const [manualOverrides, setManualOverrides] = useState<QmoManualResourceOverride[]>([]);
  const [manualModalOpen, setManualModalOpen] = useState(false);
  const [state, setState] = useState<"loading" | "ready" | "missing">("loading");
  const [refreshing, setRefreshing] = useState(false);
  const qmoDates = useMemo(() => uniqueDates(dates).slice(0, 31), [dates]);
  const qmoDatesKey = qmoDates.join("|");

  useEffect(() => {
    let cancelled = false;
    setRefreshing(true);
    setState((current) => (current === "ready" ? "ready" : "loading"));
    if (!Number.isFinite(portCd)) { setState("missing"); setRefreshing(false); return; }
    if (qmoDates.length === 0) { setState("missing"); setRefreshing(false); return; }
    const primaryDate = qmoDates[qmoDates.length - 1];
    Promise.all([
      qmoDates.length === 1 ? fetchQmoResourceBoard({ port_cd: portCd, date: primaryDate }) : Promise.resolve(null),
      fetchQmoTablesLimited(portCd, qmoDates),
    ])
      .then(([b, fetchedTables]) => {
        if (cancelled) return;
        setBoard(b);
        setTables(fetchedTables);
        setState((b?.hasQmoData || fetchedTables.some((table) => table.hasQmoData)) ? "ready" : "missing");
      })
      .catch(() => { if (!cancelled) setState((current) => (current === "ready" ? "ready" : "missing")); })
      .finally(() => { if (!cancelled) setRefreshing(false); });
    return () => { cancelled = true; };
  }, [portCd, qmoDates.length, qmoDatesKey]);

  useEffect(() => {
    let cancelled = false;
    setManualOverrides([]);
    if (!MANUAL_RESOURCE_ENTRY_ENABLED || portCd !== KHAFJI_PORT_CD || qmoDates.length !== 1) return;
    fetchQmoManualResources({ port_cd: portCd, date: qmoDates[0] })
      .then((response) => { if (!cancelled) setManualOverrides(response.overrides); })
      .catch(() => { if (!cancelled) setManualOverrides([]); });
    return () => { cancelled = true; };
  }, [portCd, qmoDates.length, qmoDatesKey]);

  const baseShifts = useMemo(() => buildResourceStacks(tables, activeGroup), [tables, activeGroup]);
  const shifts = useMemo(
    () => applyManualResourceOverrides(baseShifts, manualOverrides),
    [baseShifts, manualOverrides],
  );

  const availableShiftIds = useMemo(
    () => new Set(shifts.map((shift) => shift.shiftId)),
    [shifts],
  );

  // If the (auto-)selected munaubah has no bar for the active flow there is
  // nothing to click to release it — drop the lock so the table never
  // dead-ends on an empty filter.
  useEffect(() => {
    if (state !== "ready" || !selectedShiftId) return;
    if (!availableShiftIds.has(selectedShiftId)) onShiftSelect(null);
  }, [state, selectedShiftId, availableShiftIds, onShiftSelect]);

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
  const totals = shifts.map((shift) =>
    RESOURCE_SEGMENTS.reduce((sum, seg) => sum + Math.max(0, Math.round(shift.values[seg.key] ?? 0)), 0),
  );
  const maxTotal = Math.max(1, ...totals);
  const totalResources = totals.reduce((sum, total) => sum + total, 0);
  const visibleSegments = RESOURCE_SEGMENTS.filter((seg) =>
    shifts.some((shift) => (shift.values[seg.key] ?? 0) > 0),
  );
  const manualEntryAvailable =
    MANUAL_RESOURCE_ENTRY_ENABLED && portCd === KHAFJI_PORT_CD && qmoDates.length === 1 && shifts.length > 0;

  return (
    <div className={`rased-gmo-strip ${refreshing ? "is-refreshing" : ""}`}>
      <div className="rased-gmo-chart-head">
        <div>
          <div className="rased-gmo-title-row">
            <strong>{isAr ? "توزيع الموارد حسب المناوبة" : "Resource distribution by shift"}</strong>
            {manualEntryAvailable ? (
              <button
                type="button"
                className="rased-manual-resource-trigger"
                onClick={() => setManualModalOpen(true)}
              >
                {isAr ? "إضافة الموارد يدويًا" : "Manual entry"}
              </button>
            ) : null}
          </div>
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
              const isSelected = selectedShiftId === shift.shiftId;
              const isDimmed = Boolean(selectedShiftId && !isSelected);
              return (
                <button
                  type="button"
                  key={shift.shiftId || index}
                  className={`rased-gmo-stack-column ${isSelected ? "is-selected" : ""} ${isDimmed ? "is-dimmed" : ""}`}
                  aria-label={`${isAr ? shift.shiftName : shift.shiftNameEn}: ${formatNum(total, lang)}`}
                  aria-pressed={isSelected}
                  onClick={() => onShiftSelect(isSelected ? null : shift.shiftId)}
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
                </button>
              );
            })}
          </div>
        </>
      ) : (
        <div className="rased-gmo-strip is-missing">
          {isAr ? "لا توجد مناوبات موارد كافية للرسم" : "No shift resources available to chart"}
        </div>
      )}
      {manualModalOpen && manualEntryAvailable ? (
        <ManualResourcesModal
          portCd={portCd}
          date={qmoDates[0]}
          shifts={shifts}
          selectedShiftId={selectedShiftId}
          lang={lang}
          onClose={() => setManualModalOpen(false)}
          onSaved={(override) => {
            setManualOverrides((current) => mergeManualOverride(current, override));
            onShiftSelect(override.shift_id);
          }}
        />
      ) : null}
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
  const [selectedResourceShiftId, setSelectedResourceShiftId] = useState<string | null>(null);
  const [eventFilter, setEventFilter] = useState<DashboardEventFilter>({ source: null });
  const chartHeight = useChartHeight();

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

  // Day mode auto-selects the current munaubah so the chart highlights it and
  // the table opens on the shift the operator is actually working. Week/month
  // (and non-today days) start unfiltered; clicking the active bar deselects.
  useEffect(() => {
    setSelectedResourceShiftId(isDay ? currentShiftIdForDate(qmoDate) : null);
  }, [activeGroup, timeframe, qmoDate, isDay]);

  useEffect(() => {
    setEventFilter({ source: null });
  }, [port.portCd, timeframe, selectedDate, dateRange?.from, dateRange?.to]);

  function handleChartPointSelect(date: string) {
    onDrilldownDateChange(date);
    setEventFilter({ source: "chart", date });
  }

  function handleEventFilterChange(next: DashboardEventFilter) {
    setEventFilter(next);
    if (next.date && !isDay) {
      onDrilldownDateChange(next.date);
    }
  }

  return (
    <div className={`rased-dashboard ${isAr ? "is-ar" : "is-en"} ${isDay ? "is-day" : "is-range"}`} dir={isAr ? "rtl" : "ltr"}>
      {/* The grid itself is dir="ltr" so the columns stay PHYSICALLY fixed
          (Left=resources, Center=charts/map, Right=alerts/events) in both
          languages. Each column re-asserts its own text direction below so
          Arabic content still reads RTL inside its physical column. */}
      <div className={`rased-dashboard-grid ${rightColumnCollapsed ? "is-context-collapsed" : ""}`} dir="ltr">
        {/* LEFT — GMO / resources */}
        <aside className="rased-dash-gmo" dir={isAr ? "rtl" : "ltr"}>
          <div className="rased-dash-gmo-top">
            <div className="rased-dash-col-head">
              <h3>{isAr ? "موارد المنفذ" : "Port resources"}</h3>
              <span className="rased-dash-col-sub">{trafficGroupLabel(activeGroup, lang)}</span>
            </div>
            <ResourceReadinessStrip
              portCd={portCdNum}
              dates={qmoDates}
              lang={lang}
              activeGroup={activeGroup}
              selectedShiftId={selectedResourceShiftId}
              onShiftSelect={setSelectedResourceShiftId}
            />
          </div>
          <div className="rased-dash-gmo-table">
            <QmoResourceTable
              portCd={portCdNum}
              selectedDate={qmoDate}
              activeGroup={activeGroup}
              /* The dashboard owns munaubah selection (chart + table together);
                 the table's own time-based auto-filter would fight it. */
              autoShiftFilter={false}
              selectedShiftId={selectedResourceShiftId}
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
                height={chartHeight}
              />
            ) : forecastLoading && windowed.length === 0 ? (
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
                onPointClick={handleChartPointSelect}
                height={chartHeight}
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
                    height={Math.max(210, chartHeight - 40)}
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
              onDaySelect={isDay ? undefined : onDrilldownDateChange}
              filter={eventFilter}
              onFilterChange={handleEventFilterChange}
              onClearFilter={() => setEventFilter({ source: null })}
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
