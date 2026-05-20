"use client";

import { useEffect, useMemo, useState } from "react";
import { PORT_SEEDS } from "../data/ports";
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
    missingBody: "بيانات حالة الموارد غير مرفوعة بعد. حدث البيانات من بوابة الإدارة ثم أعد فتح حالة الموارد.",
    failedTitle: "تعذر تحميل جدول الموارد",
    failedBody: "تعذر عرض التفاصيل الآن. حدث بيانات الموارد ثم حاول مرة أخرى.",
    filters: "فلاتر",
    date: "التاريخ",
    port: "المنفذ",
    direction: "اتجاه الحركة",
    procedure: "الإجراء / نوع المسار",
    shift: "المناوبة",
    all: "الكل",
    arrival: "قدوم",
    departure: "مغادرة",
    shift1: "المناوبة الأولى",
    shift2: "المناوبة الثانية",
    shift3: "المناوبة الثالثة",
    clear: "إعادة تعيين",
    freshness: "آخر تحديث",
    noMatches: "لا توجد صفوف مطابقة للفلاتر الحالية",
    countShown: "صف معروض",
    countCritical: "حرج",
    countAttention: "يحتاج متابعة",
    countStable: "مستقر",
    colDate: "التاريخ",
    colPort: "المنفذ",
    colDirection: "الاتجاه",
    colProcedure: "الإجراء",
    colLaneType: "نوع المسار",
    colShift: "المناوبة",
    colLanesCurrent: "المسارات الحالية",
    colLanesRecommended: "الموصى به",
    colLanesGap: "فرق المسارات",
    colEmpsCurrent: "الموظفون الحاليون",
    colEmpsRecommended: "الموصى به",
    colEmpsGap: "فرق الموظفين",
    colStatus: "الحالة",
    statusStable: "مستقر",
    statusAttention: "متابعة",
    statusCritical: "حرج",
    statusEmpty: "لا توجد خطة",
    dash: "-",
    laneSuffix: "مسار",
    empSuffix: "موظف",
  },
  en: {
    loading: "Loading resource status...",
    missingTitle: "No resource status data for this port",
    missingBody:
      "Resource status data has not been uploaded yet. Update the data from the admin portal, then reopen Resource Status.",
    failedTitle: "Could not load Resource Status table",
    failedBody: "Could not show details right now. Refresh resource data and try again.",
    filters: "Filters",
    date: "Date",
    port: "Port",
    direction: "Direction",
    procedure: "Procedure / Lane type",
    shift: "Shift",
    all: "All",
    arrival: "Arrival",
    departure: "Departure",
    shift1: "Shift 1",
    shift2: "Shift 2",
    shift3: "Shift 3",
    clear: "Reset",
    freshness: "Updated",
    noMatches: "No rows match the current filters",
    countShown: "shown",
    countCritical: "critical",
    countAttention: "needs attention",
    countStable: "stable",
    colDate: "Date",
    colPort: "Port",
    colDirection: "Direction",
    colProcedure: "Procedure",
    colLaneType: "Lane type",
    colShift: "Shift",
    colLanesCurrent: "Current lanes",
    colLanesRecommended: "Recommended",
    colLanesGap: "Extra lanes",
    colEmpsCurrent: "Current staff",
    colEmpsRecommended: "Recommended",
    colEmpsGap: "Extra staff",
    colStatus: "Status",
    statusStable: "Stable",
    statusAttention: "Attention",
    statusCritical: "Critical",
    statusEmpty: "No plan",
    dash: "-",
    laneSuffix: "lanes",
    empSuffix: "staff",
  },
} as const;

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

function procedureLabel(row: QmoResourceTableRow, lang: Lang): string {
  return lang === "ar" ? row.procedureAr || row.procedure : row.procedure || row.procedureAr;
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

function formatFreshness(value: string | null | undefined, lang: Lang): string {
  if (!value) return LABELS[lang].dash;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return new Intl.DateTimeFormat(lang === "ar" ? "ar-SA" : "en-US", {
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(parsed);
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

function statusSortRank(kind: StatusKind): number {
  if (kind === "critical") return 0;
  if (kind === "attention") return 1;
  if (kind === "stable") return 2;
  return 3;
}

export function QmoResourceTable({ portCd, selectedDate, lang }: Props) {
  const labels = LABELS[lang];
  const [table, setTable] = useState<QmoResourceTableResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [activePort, setActivePort] = useState<number>(portCd);
  const [activeDate, setActiveDate] = useState<string>(selectedDate);
  const [directionFilter, setDirectionFilter] = useState<DirectionFilter>("all");
  const [procedureFilter, setProcedureFilter] = useState<string>("all");
  const [shiftFilter, setShiftFilter] = useState<ShiftFilter>("all");

  useEffect(() => {
    setActivePort(portCd);
  }, [portCd]);
  useEffect(() => {
    setActiveDate(selectedDate);
  }, [selectedDate]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    fetchQmoResourceTable({ port_cd: activePort, date: activeDate })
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
  }, [activePort, activeDate]);

  const updatedAt = useMemo(() => {
    if (!table?.sourceFreshness) return null;
    return Object.values(table.sourceFreshness).filter(Boolean).sort().at(-1) ?? null;
  }, [table]);

  const procedureOptions = useMemo(() => {
    const seen = new Map<string, string>();
    for (const row of table?.rows ?? []) {
      const value = `${row.procedure}|${row.laneType ?? ""}`;
      if (seen.has(value)) continue;
      const proc = procedureLabel(row, lang);
      const lt = row.laneType ? ` · ${row.laneType}` : "";
      seen.set(value, `${proc}${lt}`);
    }
    return Array.from(seen.entries()).sort((a, b) => a[1].localeCompare(b[1]));
  }, [table?.rows, lang]);

  const flatRows = useMemo(() => buildFlatRows(table?.rows ?? []), [table?.rows]);
  const filteredRows = useMemo(() => {
    return flatRows.filter((item) => {
      if (directionFilter !== "all" && directionKind(item.row) !== directionFilter) return false;
      if (shiftFilter !== "all" && item.shiftId !== shiftFilter) return false;
      if (procedureFilter !== "all") {
        const key = `${item.row.procedure}|${item.row.laneType ?? ""}`;
        if (key !== procedureFilter) return false;
      }
      return true;
    });
  }, [flatRows, directionFilter, shiftFilter, procedureFilter]);

  const sortedRows = useMemo(() => {
    const copy = filteredRows.slice();
    copy.sort((a, b) => {
      const rankDiff = statusSortRank(a.status) - statusSortRank(b.status);
      if (rankDiff !== 0) return rankDiff;
      const shiftDiff = Number(a.shiftId) - Number(b.shiftId);
      if (shiftDiff !== 0) return shiftDiff;
      const dirA = directionKind(a.row) ?? "";
      const dirB = directionKind(b.row) ?? "";
      if (dirA !== dirB) return dirA.localeCompare(dirB);
      return procedureLabel(a.row, lang).localeCompare(procedureLabel(b.row, lang));
    });
    return copy;
  }, [filteredRows, lang]);

  const counts = useMemo(() => {
    let critical = 0;
    let attention = 0;
    let stable = 0;
    for (const item of filteredRows) {
      if (item.status === "critical") critical += 1;
      else if (item.status === "attention") attention += 1;
      else if (item.status === "stable") stable += 1;
    }
    return { critical, attention, stable, total: filteredRows.length };
  }, [filteredRows]);

  const portName = useMemo(() => {
    const seed = PORT_SEEDS.find((p) => Number(p.portCd) === activePort);
    if (seed) return lang === "ar" ? seed.nameAr : seed.nameEn;
    return table?.portName ?? String(activePort);
  }, [activePort, lang, table?.portName]);

  const tableDate = table?.date ?? activeDate;

  const hasActiveFilters =
    directionFilter !== "all" || shiftFilter !== "all" || procedureFilter !== "all";

  function resetFilters() {
    setDirectionFilter("all");
    setShiftFilter("all");
    setProcedureFilter("all");
  }

  return (
    <div className="rased-qmo-table-wrap" dir={lang === "ar" ? "rtl" : "ltr"}>
      <div className="rased-qmo-table-meta">
        <span>
          {labels.colPort}: <strong>{portName}</strong>
        </span>
        <span>
          {labels.date}: <strong>{tableDate}</strong>
        </span>
        <span>
          {labels.freshness}: <strong>{formatFreshness(updatedAt, lang)}</strong>
        </span>
      </div>

      <div
        className="rased-qmo-filter-row"
        role="group"
        aria-label={labels.filters}
      >
        <label className="rased-qmo-filter-field">
          <span>{labels.date}</span>
          <input
            type="date"
            value={activeDate}
            onChange={(event) => setActiveDate(event.target.value || activeDate)}
          />
        </label>

        <label className="rased-qmo-filter-field">
          <span>{labels.port}</span>
          <select
            value={String(activePort)}
            onChange={(event) => setActivePort(Number(event.target.value))}
          >
            {PORT_SEEDS.map((port) => (
              <option key={port.portCd} value={port.portCd}>
                {lang === "ar" ? port.nameAr : port.nameEn}
              </option>
            ))}
          </select>
        </label>

        <label className="rased-qmo-filter-field">
          <span>{labels.direction}</span>
          <select
            value={directionFilter}
            onChange={(event) => setDirectionFilter(event.target.value as DirectionFilter)}
          >
            <option value="all">{labels.all}</option>
            <option value="arrival">{labels.arrival}</option>
            <option value="departure">{labels.departure}</option>
          </select>
        </label>

        <label className="rased-qmo-filter-field">
          <span>{labels.procedure}</span>
          <select
            value={procedureFilter}
            onChange={(event) => setProcedureFilter(event.target.value)}
            disabled={procedureOptions.length === 0}
          >
            <option value="all">{labels.all}</option>
            {procedureOptions.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>

        <label className="rased-qmo-filter-field">
          <span>{labels.shift}</span>
          <select
            value={shiftFilter}
            onChange={(event) => setShiftFilter(event.target.value as ShiftFilter)}
          >
            {SHIFT_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {labels[option.labelKey]}
              </option>
            ))}
          </select>
        </label>

        {hasActiveFilters ? (
          <button
            type="button"
            className="rased-qmo-clear"
            onClick={resetFilters}
          >
            {labels.clear}
          </button>
        ) : null}
      </div>

      {loading ? (
        <div className="rased-qmo-table-loading">{labels.loading}</div>
      ) : error ? (
        <div className="rased-resource-empty-state" role="status">
          <strong>{labels.failedTitle}</strong>
          <span>{labels.failedBody}</span>
        </div>
      ) : !table?.hasQmoData || table.rows.length === 0 ? (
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
      ) : (
        <div className="rased-qmo-table-body">
          <div className="rased-qmo-counts" aria-live="polite">
            <span className="rased-qmo-count">
              <strong>{formatNumber(counts.total, lang)}</strong>
              <small>{labels.countShown}</small>
            </span>
            <span className={`rased-qmo-count is-critical ${counts.critical > 0 ? "is-active" : ""}`}>
              <strong>{formatNumber(counts.critical, lang)}</strong>
              <small>{labels.countCritical}</small>
            </span>
            <span className={`rased-qmo-count is-attention ${counts.attention > 0 ? "is-active" : ""}`}>
              <strong>{formatNumber(counts.attention, lang)}</strong>
              <small>{labels.countAttention}</small>
            </span>
            <span className={`rased-qmo-count is-stable ${counts.stable > 0 ? "is-active" : ""}`}>
              <strong>{formatNumber(counts.stable, lang)}</strong>
              <small>{labels.countStable}</small>
            </span>
          </div>

          {sortedRows.length === 0 ? (
            <div className="rased-resource-empty-state rased-resource-empty-state-compact" role="status">
              <strong>{labels.noMatches}</strong>
            </div>
          ) : (
            <div className="rased-qmo-table-scroll">
              <table className="rased-qmo-flat-table" aria-label={labels.filters}>
                <thead>
                  <tr>
                    <th scope="col">{labels.colDate}</th>
                    <th scope="col">{labels.colPort}</th>
                    <th scope="col">{labels.colDirection}</th>
                    <th scope="col">{labels.colProcedure}</th>
                    <th scope="col">{labels.colLaneType}</th>
                    <th scope="col">{labels.colShift}</th>
                    <th scope="col" className="is-number">{labels.colLanesCurrent}</th>
                    <th scope="col" className="is-number">{labels.colLanesRecommended}</th>
                    <th scope="col" className="is-number">{labels.colLanesGap}</th>
                    <th scope="col" className="is-number">{labels.colEmpsCurrent}</th>
                    <th scope="col" className="is-number">{labels.colEmpsRecommended}</th>
                    <th scope="col" className="is-number">{labels.colEmpsGap}</th>
                    <th scope="col">{labels.colStatus}</th>
                  </tr>
                </thead>
                <tbody>
                  {sortedRows.map((item) => {
                    const dirKind = directionKind(item.row);
                    return (
                      <tr key={item.key} className={`is-${item.status}`}>
                        <td>{tableDate}</td>
                        <td>{portName}</td>
                        <td>
                          <span className={`rased-qmo-direction-pill is-${dirKind ?? "neutral"}`}>
                            {directionLabel(item.row, lang)}
                          </span>
                        </td>
                        <td>{procedureLabel(item.row, lang)}</td>
                        <td>
                          {item.row.laneType ? (
                            <span className="rased-qmo-lane-type-token">{item.row.laneType}</span>
                          ) : (
                            <span className="rased-qmo-muted">{labels.dash}</span>
                          )}
                        </td>
                        <td>{shiftLabel(item.shiftId, lang)}</td>
                        <td className="is-number">{formatNumber(item.cell.currentLanes, lang)}</td>
                        <td className="is-number">{formatNumber(item.cell.recommendedLanes, lang)}</td>
                        <td className={`is-number ${item.laneGap && item.laneGap > 0 ? "is-gap" : ""}`}>
                          {item.laneGap == null
                            ? labels.dash
                            : item.laneGap > 0
                              ? `+${formatNumber(item.laneGap, lang)}`
                              : formatNumber(0, lang)}
                        </td>
                        <td className="is-number">{formatNumber(item.cell.currentEmployees, lang)}</td>
                        <td className="is-number">{formatNumber(item.cell.recommendedEmployees, lang)}</td>
                        <td className={`is-number ${item.empGap && item.empGap > 0 ? "is-gap" : ""}`}>
                          {item.empGap == null
                            ? labels.dash
                            : item.empGap > 0
                              ? `+${formatNumber(item.empGap, lang)}`
                              : formatNumber(0, lang)}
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
      )}
    </div>
  );
}
