"use client";

import { useEffect, useMemo, useState } from "react";
import {
  fetchQmoResourceTable,
  type QmoResourceTableResponse,
  type QmoResourceTableRow,
  type QmoResourceShiftCell,
} from "@/lib/api/rased-api";

type Lang = "ar" | "en";
type DirectionFilter = "all" | "arrival" | "departure";
type ShiftFilter = "all" | "1" | "2" | "3";
type StatusKind = "stable" | "attention" | "critical" | "empty";

interface Props {
  portCd: number;
  selectedDate: string;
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
    shift: "المناوبة",
    all: "الكل",
    arrival: "قدوم",
    departure: "مغادرة",
    shift1: "المناوبة الأولى",
    shift2: "المناوبة الثانية",
    shift3: "المناوبة الثالثة",
    clear: "إعادة تعيين",
    noMatches: "لا توجد صفوف مطابقة للفلاتر الحالية",
    shown: "المعروض",
    critical: "حرج",
    attention: "متابعة",
    colRecommendedLanes: "المسارات المقترح فتحها",
    colRecommendedEmployees: "الموظفون المقترح تعيينهم",
    colStatus: "الحالة",
    current: "الحالي",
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
    shift: "Shift",
    all: "All",
    arrival: "Arrival",
    departure: "Departure",
    shift1: "Shift 1",
    shift2: "Shift 2",
    shift3: "Shift 3",
    clear: "Reset",
    noMatches: "No rows match the current filters",
    shown: "Shown",
    critical: "Critical",
    attention: "Attention",
    colRecommendedLanes: "Recommended lanes to open",
    colRecommendedEmployees: "Recommended employees",
    colStatus: "Status",
    current: "Current",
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

function directionLabel(row: QmoResourceTableRow, lang: Lang): string {
  const kind = directionKind(row);
  if (kind === "arrival") return LABELS[lang].arrival;
  if (kind === "departure") return LABELS[lang].departure;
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

function shiftLabel(shiftId: string, lang: Lang): string {
  const labels = LABELS[lang];
  if (shiftId === "1") return labels.shift1;
  if (shiftId === "2") return labels.shift2;
  if (shiftId === "3") return labels.shift3;
  return shiftId;
}

function formatNumber(value: number | null | undefined, lang: Lang): string {
  if (value == null || Number.isNaN(value)) return LABELS[lang].dash;
  return new Intl.NumberFormat(lang === "ar" ? "ar-SA" : "en-US", {
    maximumFractionDigits: 0,
  }).format(value);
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

function statusLabel(kind: StatusKind, lang: Lang): string {
  const labels = LABELS[lang];
  if (kind === "critical") return labels.statusCritical;
  if (kind === "attention") return labels.statusAttention;
  if (kind === "empty") return labels.statusEmpty;
  return labels.statusStable;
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
  for (const row of rows) {
    for (const cell of row.shifts) {
      out.push({
        key: `${row.direction}|${row.procedure}|${row.laneType ?? ""}|${cell.shiftId}`,
        row,
        cell,
        shiftId: cell.shiftId,
        status: classifyStatus(cell),
        laneGap: resourceGap(cell.currentLanes, cell.recommendedLanes, cell.extraLanes),
        empGap: resourceGap(cell.currentEmployees, cell.recommendedEmployees, cell.extraEmployees),
      });
    }
  }
  return out;
}

export function QmoResourceTable({ portCd, selectedDate, lang }: Props) {
  const labels = LABELS[lang];
  const [table, setTable] = useState<QmoResourceTableResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [directionFilter, setDirectionFilter] = useState<DirectionFilter>("all");
  const [procedureFilter, setProcedureFilter] = useState<string>("all");
  const [shiftFilter, setShiftFilter] = useState<ShiftFilter>("all");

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
    for (const row of table?.rows ?? []) {
      const value = `${row.procedure}|${row.laneType ?? ""}`;
      if (seen.has(value)) continue;
      const lt = laneTypeLabel(row.laneType, lang);
      seen.set(value, lt ? `${procedureLabel(row, lang)} · ${lt}` : procedureLabel(row, lang));
    }
    return Array.from(seen.entries()).sort((a, b) => a[1].localeCompare(b[1], lang === "ar" ? "ar" : "en"));
  }, [table?.rows, lang]);

  const flatRows = useMemo(() => buildFlatRows(table?.rows ?? []), [table?.rows]);

  const filteredRows = useMemo(() => {
    const result = flatRows.filter((item) => {
      if (directionFilter !== "all" && directionKind(item.row) !== directionFilter) return false;
      if (shiftFilter !== "all" && item.shiftId !== shiftFilter) return false;
      if (procedureFilter !== "all") {
        const key = `${item.row.procedure}|${item.row.laneType ?? ""}`;
        if (key !== procedureFilter) return false;
      }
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
  }, [flatRows, directionFilter, shiftFilter, procedureFilter, lang]);

  const counts = useMemo(() => {
    let critical = 0;
    let attention = 0;
    for (const item of filteredRows) {
      if (item.status === "critical") critical += 1;
      else if (item.status === "attention") attention += 1;
    }
    return { critical, attention, total: filteredRows.length };
  }, [filteredRows]);

  const hasActiveFilters =
    directionFilter !== "all" || shiftFilter !== "all" || procedureFilter !== "all";

  function resetFilters() {
    setDirectionFilter("all");
    setShiftFilter("all");
    setProcedureFilter("all");
  }

  if (loading) {
    return <div className="rased-qmo-table-loading">{labels.loading}</div>;
  }

  if (error) {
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
    <div className="rased-qmo-table-wrap" dir={lang === "ar" ? "rtl" : "ltr"}>
      <div className="rased-qmo-toolbar">
        <div className="rased-qmo-toolbar-filters">
          <select
            aria-label={labels.direction}
            value={directionFilter}
            onChange={(event) => setDirectionFilter(event.target.value as DirectionFilter)}
          >
            <option value="all">{labels.direction}: {labels.all}</option>
            <option value="arrival">{labels.arrival}</option>
            <option value="departure">{labels.departure}</option>
          </select>

          <select
            aria-label={labels.procedure}
            value={procedureFilter}
            onChange={(event) => setProcedureFilter(event.target.value)}
            disabled={procedureOptions.length === 0}
          >
            <option value="all">{labels.procedure}: {labels.all}</option>
            {procedureOptions.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>

          <select
            aria-label={labels.shift}
            value={shiftFilter}
            onChange={(event) => setShiftFilter(event.target.value as ShiftFilter)}
          >
            {SHIFT_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.value === "all" ? `${labels.shift}: ${labels.all}` : labels[option.labelKey]}
              </option>
            ))}
          </select>

          {hasActiveFilters ? (
            <button type="button" className="rased-qmo-clear" onClick={resetFilters}>
              {labels.clear}
            </button>
          ) : null}
        </div>

        <div className="rased-qmo-toolbar-summary" aria-live="polite">
          <span>
            {labels.shown}: <strong>{formatNumber(counts.total, lang)}</strong>
          </span>
          {counts.critical > 0 ? (
            <span className="is-critical">
              {labels.critical}: <strong>{formatNumber(counts.critical, lang)}</strong>
            </span>
          ) : null}
          {counts.attention > 0 ? (
            <span className="is-attention">
              {labels.attention}: <strong>{formatNumber(counts.attention, lang)}</strong>
            </span>
          ) : null}
        </div>
      </div>

      {filteredRows.length === 0 ? (
        <div className="rased-resource-empty-state rased-resource-empty-state-compact" role="status">
          <strong>{labels.noMatches}</strong>
        </div>
      ) : (
        <div className="rased-qmo-table-scroll">
          <table className="rased-qmo-flat-table">
            <thead>
              <tr>
                <th scope="col">{labels.direction}</th>
                <th scope="col">{labels.procedure}</th>
                <th scope="col">{labels.shift}</th>
                <th scope="col" className="is-number">{labels.colRecommendedLanes}</th>
                <th scope="col" className="is-number">{labels.colRecommendedEmployees}</th>
                <th scope="col">{labels.colStatus}</th>
              </tr>
            </thead>
            <tbody>
              {filteredRows.map((item) => {
                const dirKind = directionKind(item.row);
                const lt = laneTypeLabel(item.row.laneType, lang);
                return (
                  <tr key={item.key} className={`is-${item.status}`}>
                    <td>
                      <span className={`rased-qmo-direction-pill is-${dirKind ?? "neutral"}`}>
                        {directionLabel(item.row, lang)}
                      </span>
                    </td>
                    <td>
                      <span className="rased-qmo-procedure-name">{procedureLabel(item.row, lang)}</span>
                      {lt ? <span className="rased-qmo-lane-type-token">{lt}</span> : null}
                    </td>
                    <td>{shiftLabel(item.shiftId, lang)}</td>
                    <td className="is-number">
                      <strong>{formatNumber(item.cell.recommendedLanes, lang)}</strong>
                      <small>
                        {labels.current} {formatNumber(item.cell.currentLanes, lang)}
                        {item.laneGap && item.laneGap > 0 ? (
                          <b className="rased-qmo-gap"> · +{formatNumber(item.laneGap, lang)}</b>
                        ) : null}
                      </small>
                    </td>
                    <td className="is-number">
                      <strong>{formatNumber(item.cell.recommendedEmployees, lang)}</strong>
                      <small>
                        {labels.current} {formatNumber(item.cell.currentEmployees, lang)}
                        {item.empGap && item.empGap > 0 ? (
                          <b className="rased-qmo-gap"> · +{formatNumber(item.empGap, lang)}</b>
                        ) : null}
                      </small>
                    </td>
                    <td>
                      <span className={`rased-qmo-status-pill is-${item.status}`}>
                        {statusLabel(item.status, lang)}
                      </span>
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
