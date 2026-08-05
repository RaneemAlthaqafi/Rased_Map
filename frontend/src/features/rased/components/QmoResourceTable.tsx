"use client";

import { useEffect, useMemo, useState } from "react";
import {
  fetchQmoResourceTable,
  type QmoResourceTableResponse,
  type QmoResourceTableRow,
  type QmoResourceShiftCell,
} from "@/lib/api/rased-api";
import {
  directionKindForGroup,
  flowKindForGroup,
  type TrafficGroup,
} from "../lib/trafficFilters";
import { currentShiftIdForDate } from "../lib/qmoShifts";

type Lang = "ar" | "en";
type DirectionFilter = "all" | "arrival" | "departure";
type LaneKind = "passenger" | "cargo";
type ShiftFilter = "all" | "1" | "2" | "3";
type StatusKind = "stable" | "attention" | "critical" | "empty";

interface Props {
  portCd: number;
  selectedDate: string;
  activeGroup?: TrafficGroup | null;
  autoShiftFilter?: boolean;
  selectedShiftId?: string | null;
  hideToolbar?: boolean;
  lang: Lang;
}

const LABELS = {
  ar: {
    loading: "جاري تحميل حالة الموارد...",
    missingTitle: "لا توجد بيانات موارد لهذا المنفذ",
    missingBody:
      "بيانات حالة الموارد غير مرفوعة بعد. حدّث البيانات من بوابة الإدارة ثم أعد فتح حالة الموارد.",
    failedTitle: "تعذر تحميل جدول الموارد",
    failedBody: "تعذر عرض التفاصيل الآن. حدّث بيانات الموارد ثم حاول مرة أخرى.",
    direction: "اتجاه الحركة",
    procedure: "الإجراء",
    laneType: "نوع المسار",
    shift: "المناوبة",
    all: "الكل",
    arrival: "قدوم",
    departure: "مغادرة",
    import: "وارد",
    export: "صادر",
    shift1: "المناوبة الأولى",
    shift2: "المناوبة الثانية",
    shift3: "المناوبة الثالثة",
    clear: "إعادة تعيين",
    noMatches: "لا توجد صفوف مطابقة للفلاتر الحالية",
    shown: "المعروض",
    critical: "حرج",
    attention: "متابعة",
    colRecommendedLanes: "مسارات مقترحة",
    colRecommendedEmployees: "موظفون مقترحون",
    colStatus: "الحالة",
    statusStable: "مستقر",
    statusAttention: "متابعة",
    statusCritical: "حرج",
    statusEmpty: "لا توجد خطة",
    dash: "—",
  },
  en: {
    loading: "Loading resource status...",
    missingTitle: "No resource status data for this port",
    missingBody:
      "Resource status data has not been uploaded yet. Update the data from the admin portal, then reopen Resource Status.",
    failedTitle: "Could not load Resource Status table",
    failedBody: "Could not show details right now. Refresh resource data and try again.",
    direction: "Direction",
    procedure: "Procedure",
    laneType: "Lane type",
    shift: "Shift",
    all: "All",
    arrival: "Arrival",
    departure: "Departure",
    import: "Import",
    export: "Export",
    shift1: "Shift 1",
    shift2: "Shift 2",
    shift3: "Shift 3",
    clear: "Reset",
    noMatches: "No rows match the current filters",
    shown: "Shown",
    critical: "Critical",
    attention: "Attention",
    colRecommendedLanes: "Rec. lanes",
    colRecommendedEmployees: "Rec. staff",
    colStatus: "Status",
    statusStable: "Stable",
    statusAttention: "Attention",
    statusCritical: "Critical",
    statusEmpty: "No plan",
    dash: "—",
  },
} as const;

const PROCEDURE_AR: Record<string, string> = {
  passport: "تسجيل جوازات",
  registration: "تسجيل مركبات",
  "x-ray": "أشعة",
  xray: "أشعة",
  "manual inspection": "تفتيش يدوي",
  "inspection k9": "تفتيش أمني (K9)",
  sorting: "فرز",
  clearance: "فسح",
  insurance: "تأمين",
  appointment: "حجز موعد",
  "tracking sealing": "تتبع وتختيم",
};

const PROCEDURE_EN: Record<string, string> = {
  passport: "Passport",
  registration: "Vehicle registration",
  "x-ray": "X-ray",
  xray: "X-ray",
  "manual inspection": "Manual inspection",
  "inspection k9": "K9 inspection",
  sorting: "Sorting",
  clearance: "Clearance",
  insurance: "Insurance",
  appointment: "Appointment",
  "tracking sealing": "Tracking & sealing",
};

const LANE_TYPE_AR: Record<string, string> = {
  cargo: "شحن",
  passenger: "ركاب",
};

const PROCEDURE_ORDER = [
  "passport",
  "registration",
  "manual inspection",
  "x-ray",
  "inspection k9",
  "sorting",
  "clearance",
  "insurance",
  "appointment",
  "tracking sealing",
];

const SHIFT_OPTIONS: Array<{ value: ShiftFilter; labelKey: "all" | "shift1" | "shift2" | "shift3" }> = [
  { value: "all", labelKey: "all" },
  { value: "1", labelKey: "shift1" },
  { value: "2", labelKey: "shift2" },
  { value: "3", labelKey: "shift3" },
];

function directionKind(row: QmoResourceTableRow): Exclude<DirectionFilter, "all"> | null {
  const key = `${row.direction} ${row.directionAr}`.toLowerCase();
  if (key.includes("depart") || key.includes("out") || key.includes("export")) return "departure";
  if (key.includes("arrival") || key.includes("in") || key.includes("import")) return "arrival";
  return null;
}

function laneTypeKind(laneType: string | null | undefined): LaneKind | null {
  const key = (laneType ?? "").trim().toLowerCase();
  if (!key) return null;
  if (key.includes("cargo") || key.includes("truck") || key.includes("freight") || key.includes("شحن")) return "cargo";
  if (key.includes("passenger") || key.includes("ركاب") || key.includes("car")) return "passenger";
  return null;
}

function directionFilterLabel(
  direction: Exclude<DirectionFilter, "all">,
  laneKind: LaneKind | null,
  lang: Lang,
): string {
  const labels = LABELS[lang];
  if (laneKind === "cargo") {
    return direction === "arrival" ? labels.import : labels.export;
  }
  return direction === "arrival" ? labels.arrival : labels.departure;
}

function directionLabel(row: QmoResourceTableRow, lang: Lang): string {
  const kind = directionKind(row);
  if (kind) return directionFilterLabel(kind, laneTypeKind(row.laneType), lang);
  return lang === "ar" ? row.directionAr || row.direction : row.direction || row.directionAr;
}

function laneTypeLabel(laneType: string | null | undefined, lang: Lang): string | null {
  if (!laneType) return null;
  const key = laneType.trim().toLowerCase();
  if (lang === "ar") return LANE_TYPE_AR[key] ?? laneType;
  return laneType;
}

function procedureLabel(row: QmoResourceTableRow, lang: Lang): string {
  const raw = (row.procedure || row.procedureAr || "").trim();
  const key = raw.toLowerCase();
  if (lang === "ar") return PROCEDURE_AR[key] ?? row.procedureAr ?? raw;
  return PROCEDURE_EN[key] ?? raw;
}

function procedureRank(row: QmoResourceTableRow): number {
  const key = (row.procedure || "").trim().toLowerCase();
  const idx = PROCEDURE_ORDER.indexOf(key);
  return idx === -1 ? PROCEDURE_ORDER.length : idx;
}

function shiftShort(shiftId: string, lang: Lang): string {
  if (lang === "ar") {
    if (shiftId === "1") return "الأولى";
    if (shiftId === "2") return "الثانية";
    if (shiftId === "3") return "الثالثة";
    return shiftId;
  }
  return shiftId;
}

function formatNumber(value: number | null | undefined, lang: Lang): string {
  void lang; // Latin digits platform-wide regardless of language.
  if (value == null || Number.isNaN(value)) return "-";
  return new Intl.NumberFormat("en-US", {
    maximumFractionDigits: 0,
  }).format(value);
}

function isHiddenProcedure(row: QmoResourceTableRow): boolean {
  const key = `${row.procedure ?? ""} ${row.procedureAr ?? ""}`.trim().toLowerCase();
  return key.includes("passport") || key.includes("insurance") || key.includes("جواز") || key.includes("تأمين") || key.includes("تامين");
}

function normalizeShiftFilter(value: string | null | undefined): Exclude<ShiftFilter, "all"> | null {
  return value === "1" || value === "2" || value === "3" ? value : null;
}

// Shared munaubah boundaries (lib/qmoShifts) so the chart, the dashboard and
// this table always agree on what "current shift" means.
function currentShiftFilterForDate(date: string): ShiftFilter {
  return currentShiftIdForDate(date) ?? "all";
}

function resourceGap(
  current: number | null | undefined,
  needed: number | null | undefined,
  explicitGap: number | null | undefined,
): number | null {
  if (explicitGap != null && Number.isFinite(explicitGap)) return Math.max(0, Math.round(explicitGap));
  if (current == null || needed == null) return null;
  return Math.max(0, Math.round(needed - current));
}

function hasCellData(cell: QmoResourceShiftCell): boolean {
  return (
    cell.currentLanes != null ||
    cell.recommendedLanes != null ||
    cell.extraLanes != null ||
    cell.currentEmployees != null ||
    cell.recommendedEmployees != null ||
    cell.extraEmployees != null ||
    cell.utilizationPct != null ||
    Boolean(cell.status)
  );
}

function classifyStatus(cell: QmoResourceShiftCell): StatusKind {
  if (cell.recommendedLanes == null && cell.recommendedEmployees == null) return "empty";
  const status = (cell.status ?? "").toLowerCase();
  const laneGap = resourceGap(cell.currentLanes, cell.recommendedLanes, cell.extraLanes) ?? 0;
  const empGap = resourceGap(cell.currentEmployees, cell.recommendedEmployees, cell.extraEmployees) ?? 0;
  const explicitCritical =
    status.includes("critical") ||
    status.includes("red") ||
    status.includes("high") ||
    status.includes("danger");
  const explicitAttention =
    status.includes("warn") ||
    status.includes("amber") ||
    status.includes("yellow") ||
    status.includes("medium") ||
    status.includes("moderate");
  if (explicitCritical || laneGap >= 3 || empGap >= 10) return "critical";
  if (explicitAttention || laneGap > 0 || empGap > 0) return "attention";
  return "stable";
}

interface FlatRow {
  key: string;
  row: QmoResourceTableRow;
  cell: QmoResourceShiftCell;
  shiftId: string;
  status: StatusKind;
  laneGap: number | null;
  empGap: number | null;
}

function buildFlatRows(rows: QmoResourceTableRow[]): FlatRow[] {
  const out: FlatRow[] = [];
  rows.forEach((row, rowIndex) => {
    row.shifts.forEach((cell, shiftIndex) => {
      if (!hasCellData(cell)) return;
      out.push({
        key: `${row.rowId ?? rowIndex}|${row.direction}|${row.procedure}|${row.laneType ?? ""}|${cell.shiftId}|${shiftIndex}`,
        row,
        cell,
        shiftId: cell.shiftId,
        status: classifyStatus(cell),
        laneGap: resourceGap(cell.currentLanes, cell.recommendedLanes, cell.extraLanes),
        empGap: resourceGap(cell.currentEmployees, cell.recommendedEmployees, cell.extraEmployees),
      });
    });
  });
  return out;
}

export function QmoResourceTable({
  portCd,
  selectedDate,
  activeGroup = null,
  autoShiftFilter = true,
  selectedShiftId = null,
  hideToolbar = false,
  lang,
}: Props) {
  const labels = LABELS[lang];
  const [table, setTable] = useState<QmoResourceTableResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [directionFilter, setDirectionFilter] = useState<DirectionFilter>("all");
  const [procedureFilter, setProcedureFilter] = useState<string>("all");
  const [shiftFilter, setShiftFilter] = useState<ShiftFilter>(() => (autoShiftFilter ? currentShiftFilterForDate(selectedDate) : "all"));
  const [laneTypeFilter, setLaneTypeFilter] = useState<string>("");
  const lockedDirectionFilter = activeGroup ? directionKindForGroup(activeGroup) : null;
  const lockedLaneKind = activeGroup ? flowKindForGroup(activeGroup) : null;
  const lockedShiftFilter = normalizeShiftFilter(selectedShiftId);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    fetchQmoResourceTable({ port_cd: portCd, date: selectedDate })
      .then((payload) => {
        if (!active) return;
        setTable(payload);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError(String(err));
        setTable(null);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [portCd, selectedDate]);

  const procedureOptions = useMemo(() => {
    const seen = new Map<string, string>();
    for (const row of (table?.rows ?? []).filter((item) => !isHiddenProcedure(item))) {
      if (seen.has(row.procedure)) continue;
      seen.set(row.procedure, procedureLabel(row, lang));
    }
    return Array.from(seen.entries()).sort((a, b) => a[1].localeCompare(b[1], lang === "ar" ? "ar" : "en"));
  }, [table?.rows, lang]);

  const laneTypeOptions = useMemo(() => {
    const seen = new Map<string, string>();
    for (const row of (table?.rows ?? []).filter((item) => !isHiddenProcedure(item))) {
      const raw = (row.laneType ?? "").trim();
      if (!raw || seen.has(raw)) continue;
      seen.set(raw, laneTypeLabel(raw, lang) ?? raw);
    }
    return Array.from(seen.entries()).sort((a, b) => a[1].localeCompare(b[1], lang === "ar" ? "ar" : "en"));
  }, [table?.rows, lang]);
  const lockedLaneTypeValue = useMemo(
    () => (lockedLaneKind ? laneTypeOptions.find(([value]) => laneTypeKind(value) === lockedLaneKind)?.[0] ?? "" : ""),
    [laneTypeOptions, lockedLaneKind],
  );

  // Lane type is a required filter (no "all"). If the top flow/movement filter
  // is active, lock the table to the matching lane family and direction.
  useEffect(() => {
    if (laneTypeOptions.length === 0) {
      if (laneTypeFilter) setLaneTypeFilter("");
      return;
    }
    if (lockedLaneKind) {
      const next = lockedLaneTypeValue;
      if (laneTypeFilter !== next) setLaneTypeFilter(next);
      return;
    }
    if (!laneTypeOptions.some(([value]) => value === laneTypeFilter)) {
      setLaneTypeFilter(laneTypeOptions[0][0]);
    }
  }, [laneTypeOptions, laneTypeFilter, lockedLaneKind, lockedLaneTypeValue]);

  useEffect(() => {
    if (lockedDirectionFilter && directionFilter !== lockedDirectionFilter) {
      setDirectionFilter(lockedDirectionFilter);
    }
  }, [directionFilter, lockedDirectionFilter]);

  useEffect(() => {
    setShiftFilter(autoShiftFilter ? currentShiftFilterForDate(selectedDate) : "all");
  }, [selectedDate, activeGroup, autoShiftFilter]);

  const effectiveDirectionFilter = lockedDirectionFilter ?? directionFilter;
  const effectiveLaneTypeFilter = lockedLaneTypeValue || laneTypeFilter;
  const effectiveShiftFilter = lockedShiftFilter ?? shiftFilter;
  const selectedLaneKind = lockedLaneKind ?? laneTypeKind(effectiveLaneTypeFilter);

  const flatRows = useMemo(
    () => buildFlatRows((table?.rows ?? []).filter((item) => !isHiddenProcedure(item))),
    [table?.rows],
  );

  const filteredRows = useMemo(() => {
    const result = flatRows.filter((item) => {
      if (lockedLaneKind) {
        if (laneTypeKind(item.row.laneType) !== lockedLaneKind) return false;
      } else if (laneTypeFilter && (item.row.laneType ?? "").trim() !== laneTypeFilter) {
        return false;
      }
      if (effectiveDirectionFilter !== "all" && directionKind(item.row) !== effectiveDirectionFilter) return false;
      if (effectiveShiftFilter !== "all" && item.shiftId !== effectiveShiftFilter) return false;
      if (procedureFilter !== "all" && item.row.procedure !== procedureFilter) return false;
      return true;
    });
    result.sort((a, b) => {
      const dirA = directionKind(a.row) === "departure" ? 1 : 0;
      const dirB = directionKind(b.row) === "departure" ? 1 : 0;
      if (dirA !== dirB) return dirA - dirB;
      const procDiff = procedureRank(a.row) - procedureRank(b.row);
      if (procDiff !== 0) return procDiff;
      const procName = procedureLabel(a.row, lang).localeCompare(procedureLabel(b.row, lang));
      if (procName !== 0) return procName;
      return Number(a.shiftId) - Number(b.shiftId);
    });
    return result;
  }, [flatRows, effectiveDirectionFilter, effectiveShiftFilter, procedureFilter, laneTypeFilter, lockedLaneKind, lang]);

  const hasActiveFilters =
    (!lockedDirectionFilter && directionFilter !== "all") || (!lockedShiftFilter && shiftFilter !== "all") || procedureFilter !== "all";

  function resetFilters() {
    if (!lockedDirectionFilter) setDirectionFilter("all");
    setShiftFilter(autoShiftFilter ? currentShiftFilterForDate(selectedDate) : "all");
    setProcedureFilter("all");
  }

  if (loading && !table) {
    return <div className="rased-qmo-table-loading">{labels.loading}</div>;
  }

  if (error && !table) {
    return (
      <div className="rased-resource-empty-state" role="status">
        <strong>{labels.failedTitle}</strong>
        <span>{labels.failedBody}</span>
      </div>
    );
  }

  if (!table?.hasQmoData || table.rows.length === 0) {
    return (
      <div className="rased-resource-empty-state" role="status" aria-live="polite">
        <span className="rased-resource-empty-icon" aria-hidden>
          <svg viewBox="0 0 24 24">
            <rect x="3" y="4" width="18" height="16" rx="3" />
            <path d="M3 9h18M8 9v11M14 9v11" />
            <path d="M6 14h2M11 14h2M17 14h1M6 17h2M11 17h2M17 17h1" />
          </svg>
        </span>
        <strong>{labels.missingTitle}</strong>
        <span>{labels.missingBody}</span>
      </div>
    );
  }

  return (
    <div
      className={`rased-qmo-table-wrap ${loading ? "is-refreshing" : ""}`}
      dir={lang === "ar" ? "rtl" : "ltr"}
      aria-busy={loading}
    >
      {!hideToolbar ? (
        <div className="rased-qmo-toolbar">
          <div
            className="rased-qmo-toolbar-filters"
            role="group"
            aria-label={lang === "ar" ? "تصفية جدول الموارد" : "Filter resource table"}
          >
          {laneTypeOptions.length > 0 ? (
            <select
              aria-label={labels.laneType}
              value={effectiveLaneTypeFilter}
              onChange={(event) => setLaneTypeFilter(event.target.value)}
              disabled={!!lockedLaneKind}
            >
              {laneTypeOptions.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          ) : null}

          <select
            aria-label={labels.direction}
            value={effectiveDirectionFilter}
            onChange={(event) => setDirectionFilter(event.target.value as DirectionFilter)}
            disabled={!!lockedDirectionFilter}
          >
            <option value="all">{labels.direction}</option>
            <option value="arrival">{directionFilterLabel("arrival", selectedLaneKind, lang)}</option>
            <option value="departure">{directionFilterLabel("departure", selectedLaneKind, lang)}</option>
          </select>

          <select
            aria-label={labels.procedure}
            value={procedureFilter}
            onChange={(event) => setProcedureFilter(event.target.value)}
            disabled={procedureOptions.length === 0}
          >
            <option value="all">{labels.procedure}</option>
            {procedureOptions.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>

          <select
            aria-label={labels.shift}
            value={effectiveShiftFilter}
            onChange={(event) => setShiftFilter(event.target.value as ShiftFilter)}
            disabled={!!lockedShiftFilter}
          >
            {SHIFT_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.value === "all" ? labels.shift : labels[option.labelKey]}
              </option>
            ))}
          </select>

          {hasActiveFilters ? (
            <button type="button" className="rased-qmo-clear" onClick={resetFilters}>
              {labels.clear}
            </button>
          ) : null}
          </div>
          <span className="rased-qmo-result-count" aria-live="polite">
            <strong>{formatNumber(filteredRows.length, lang)}</strong>
            {lang === "ar" ? " نتائج" : filteredRows.length === 1 ? " result" : " results"}
          </span>
        </div>
      ) : null}

      {filteredRows.length === 0 ? (
        <div className="rased-resource-empty-state rased-resource-empty-state-compact" role="status">
          <strong>{labels.noMatches}</strong>
        </div>
      ) : (
        <div
          className="rased-qmo-table-scroll"
          tabIndex={0}
          aria-label={lang === "ar" ? "تفاصيل توزيع الموارد" : "Resource distribution details"}
        >
          <table className="rased-qmo-flat-table">
            <caption className="sr-only">
              {lang === "ar"
                ? "تفاصيل توزيع الموارد المقترحة حسب الإجراء والمناوبة"
                : "Recommended resource distribution by procedure and shift"}
            </caption>
            <colgroup>
              <col className="col-dir" />
              <col className="col-proc" />
              <col className="col-shift" />
              <col className="col-lanes" />
              <col className="col-emp" />
            </colgroup>
            <thead>
              <tr>
                <th scope="col">{labels.direction}</th>
                <th scope="col">{labels.procedure}</th>
                <th scope="col">{labels.shift}</th>
                <th scope="col" className="is-number">{labels.colRecommendedLanes}</th>
                <th scope="col" className="is-number">{labels.colRecommendedEmployees}</th>
              </tr>
            </thead>
            <tbody>
              {filteredRows.map((item) => {
                const dirKind = directionKind(item.row);
                return (
                  <tr key={item.key} className={`is-${item.status}`}>
                    <td data-label={labels.direction}>
                      <span className={`rased-qmo-direction-pill is-${dirKind ?? "neutral"}`}>
                        {directionLabel(item.row, lang)}
                      </span>
                    </td>
                    <td data-label={labels.procedure}>
                      <span className="rased-qmo-procedure-name" title={procedureLabel(item.row, lang)}>
                        {procedureLabel(item.row, lang)}
                      </span>
                    </td>
                    <td data-label={labels.shift}>{shiftShort(item.shiftId, lang)}</td>
                    <td className="is-number" data-label={labels.colRecommendedLanes}>
                      <strong>{formatNumber(item.cell.recommendedLanes, lang)}</strong>
                      {item.laneGap && item.laneGap > 0 ? (
                        <span className="rased-qmo-gap-tag">+{formatNumber(item.laneGap, lang)}</span>
                      ) : null}
                    </td>
                    <td className="is-number" data-label={labels.colRecommendedEmployees}>
                      <strong>{formatNumber(item.cell.recommendedEmployees, lang)}</strong>
                      {item.empGap && item.empGap > 0 ? (
                        <span className="rased-qmo-gap-tag">+{formatNumber(item.empGap, lang)}</span>
                      ) : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
