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
type PressureFilter = "all" | "attention" | "ok";

interface Props {
  portCd: number;
  selectedDate: string;
  lang: Lang;
}

const LABELS = {
  ar: {
    loading: "\u062c\u0627\u0631\u064a \u062a\u062d\u0645\u064a\u0644 \u062d\u0627\u0644\u0629 \u0627\u0644\u0645\u0648\u0627\u0631\u062f...",
    missingTitle: "\u0644\u0627 \u062a\u0648\u062c\u062f \u0628\u064a\u0627\u0646\u0627\u062a \u0645\u0648\u0627\u0631\u062f \u0644\u0647\u0630\u0627 \u0627\u0644\u0645\u0646\u0641\u0630",
    missingBody: "\u0628\u064a\u0627\u0646\u0627\u062a \u062d\u0627\u0644\u0629 \u0627\u0644\u0645\u0648\u0627\u0631\u062f \u063a\u064a\u0631 \u0645\u0631\u0641\u0648\u0639\u0629 \u0628\u0639\u062f. \u062d\u062f\u062b \u0627\u0644\u0628\u064a\u0627\u0646\u0627\u062a \u0645\u0646 \u0628\u0648\u0627\u0628\u0629 \u0627\u0644\u0625\u062f\u0627\u0631\u0629 \u062b\u0645 \u0623\u0639\u062f \u0641\u062a\u062d \u062d\u0627\u0644\u0629 \u0627\u0644\u0645\u0648\u0627\u0631\u062f.",
    failedTitle: "\u062a\u0639\u0630\u0631 \u062a\u062d\u0645\u064a\u0644 \u062c\u062f\u0648\u0644 \u0627\u0644\u0645\u0648\u0627\u0631\u062f",
    failedBody: "\u062a\u0639\u0630\u0631 \u0639\u0631\u0636 \u0627\u0644\u062a\u0641\u0627\u0635\u064a\u0644 \u0627\u0644\u0622\u0646. \u062d\u062f\u062b \u0628\u064a\u0627\u0646\u0627\u062a \u0627\u0644\u0645\u0648\u0627\u0631\u062f \u062b\u0645 \u062d\u0627\u0648\u0644 \u0645\u0631\u0629 \u0623\u062e\u0631\u0649.",
    direction: "\u0627\u062a\u062c\u0627\u0647 \u0627\u0644\u062d\u0631\u0643\u0629",
    procedure: "\u0627\u0644\u0625\u062c\u0631\u0627\u0621",
    lanes: "\u0645\u0633\u0627\u0631\u0627\u062a",
    employees: "\u0645\u0648\u0638\u0641\u0648\u0646",
    laneToken: "\u0645\u0633\u0627\u0631",
    employeeToken: "\u0645\u0648\u0638\u0641",
    gap: "\u0641\u062c\u0648\u0629",
    review: "\u0645\u062a\u0627\u0628\u0639\u0629",
    noPlan: "\u0644\u0627 \u062a\u0648\u062c\u062f \u062e\u0637\u0629",
    freshness: "\u0622\u062e\u0631 \u062a\u062d\u062f\u064a\u062b",
    date: "\u0627\u0644\u062a\u0627\u0631\u064a\u062e",
    arrival: "\u0642\u062f\u0648\u0645",
    departure: "\u0645\u063a\u0627\u062f\u0631\u0629",
    shift1: "\u0627\u0644\u0645\u0646\u0627\u0648\u0628\u0629 \u0627\u0644\u0623\u0648\u0644\u0649",
    shift2: "\u0627\u0644\u0645\u0646\u0627\u0648\u0628\u0629 \u0627\u0644\u062b\u0627\u0646\u064a\u0629",
    shift3: "\u0627\u0644\u0645\u0646\u0627\u0648\u0628\u0629 \u0627\u0644\u062b\u0627\u0644\u062b\u0629",
    all: "\u0627\u0644\u0643\u0644",
    allShifts: "\u0643\u0644 \u0627\u0644\u0645\u0646\u0627\u0648\u0628\u0627\u062a",
    pressure: "\u0627\u0644\u0636\u063a\u0637",
    needsAttention: "\u062a\u062d\u062a\u0627\u062c \u0645\u062a\u0627\u0628\u0639\u0629",
    ok: "\u0645\u0633\u062a\u0642\u0631",
    searchPlaceholder: "\u0627\u0628\u062d\u062b \u0639\u0646 \u0625\u062c\u0631\u0627\u0621",
    clear: "\u0645\u0633\u062d",
    noMatches: "\u0644\u0627 \u062a\u0648\u062c\u062f \u0646\u062a\u0627\u0626\u062c \u0645\u0637\u0627\u0628\u0642\u0629 \u0644\u0644\u0641\u0644\u0627\u062a\u0631 \u0627\u0644\u062d\u0627\u0644\u064a\u0629",
    procedures: "\u0625\u062c\u0631\u0627\u0621\u0627\u062a",
    plan: "\u062e\u0637\u0629 \u0627\u0644\u0645\u0648\u0627\u0631\u062f",
    stableRows: "\u0645\u0633\u062a\u0642\u0631\u0629",
  },
  en: {
    loading: "Loading resource status...",
    missingTitle: "No resource status data for this port",
    missingBody: "Resource status data has not been uploaded yet. Update the data from the admin portal, then reopen Resource Status.",
    failedTitle: "Could not load Resource Status table",
    failedBody: "Could not show details right now. Refresh resource data and try again.",
    direction: "Direction",
    procedure: "Procedure",
    lanes: "Lanes",
    employees: "Employees",
    laneToken: "Lane",
    employeeToken: "Staff",
    gap: "Gap",
    review: "Review",
    noPlan: "No plan",
    freshness: "Updated",
    date: "Date",
    arrival: "Arrival",
    departure: "Departure",
    shift1: "Shift 1",
    shift2: "Shift 2",
    shift3: "Shift 3",
    all: "All",
    allShifts: "All shifts",
    pressure: "Pressure",
    needsAttention: "Needs attention",
    ok: "OK",
    searchPlaceholder: "Search procedure",
    clear: "Clear",
    noMatches: "No results match the current filters",
    procedures: "Procedures",
    plan: "Resource plan",
    stableRows: "Stable",
  },
} as const;

function shiftLabel(shift: QmoResourceShiftCell, lang: Lang): string {
  if (lang === "ar") {
    if (shift.shiftId === "1") return LABELS.ar.shift1;
    if (shift.shiftId === "2") return LABELS.ar.shift2;
    if (shift.shiftId === "3") return LABELS.ar.shift3;
    return shift.shiftName;
  }
  return shift.shiftNameEn || `Shift ${shift.shiftId}`;
}

function directionLabel(row: QmoResourceTableRow, lang: Lang): string {
  const key = `${row.direction} ${row.directionAr}`.toLowerCase();
  if (lang === "ar") {
    if (key.includes("depart") || key.includes("out") || key.includes("export")) return LABELS.ar.departure;
    if (key.includes("arrival") || key.includes("in") || key.includes("import")) return LABELS.ar.arrival;
    return row.directionAr || row.direction;
  }
  if (key.includes("depart") || key.includes("out") || key.includes("export")) return LABELS.en.departure;
  if (key.includes("arrival") || key.includes("in") || key.includes("import")) return LABELS.en.arrival;
  return row.direction || row.directionAr;
}

function directionKind(row: QmoResourceTableRow): Exclude<DirectionFilter, "all"> | null {
  const key = `${row.direction} ${row.directionAr}`.toLowerCase();
  if (key.includes("depart") || key.includes("out") || key.includes("export")) return "departure";
  if (key.includes("arrival") || key.includes("in") || key.includes("import")) return "arrival";
  return null;
}

function formatNumber(value: number | null | undefined, lang: Lang): string {
  if (value == null || Number.isNaN(value)) return "-";
  return new Intl.NumberFormat(lang === "ar" ? "ar-SA" : "en-US", {
    maximumFractionDigits: 0,
  }).format(value);
}

function formatFreshness(value: string | null | undefined, lang: Lang): string {
  if (!value) return "-";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return new Intl.DateTimeFormat(lang === "ar" ? "ar-SA" : "en-US", {
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(parsed);
}

function resourceGap(current: number | null | undefined, needed: number | null | undefined, explicitGap?: number | null): number {
  if (explicitGap != null && Number.isFinite(explicitGap)) return Math.max(0, Math.round(explicitGap));
  if (current == null || needed == null) return 0;
  return Math.max(0, Math.round(needed - current));
}

function laneGap(cell: QmoResourceShiftCell): number {
  return resourceGap(cell.currentLanes, cell.recommendedLanes, cell.extraLanes);
}

function employeeGap(cell: QmoResourceShiftCell): number {
  return resourceGap(cell.currentEmployees, cell.recommendedEmployees, cell.extraEmployees);
}

function cellTone(cell: QmoResourceShiftCell): string {
  const status = (cell.status ?? "").toLowerCase();
  if (cell.recommendedLanes == null && cell.recommendedEmployees == null) return "is-empty";
  if (laneGap(cell) > 0 || employeeGap(cell) > 0) return "is-hot";
  if (status.includes("critical") || status.includes("red") || status.includes("high") || status.includes("danger")) return "is-hot";
  if (status.includes("warn") || status.includes("amber") || status.includes("yellow") || status.includes("medium")) return "is-watch";
  return "is-ok";
}

function cellNeedsAttention(cell: QmoResourceShiftCell): boolean {
  const tone = cellTone(cell);
  return tone === "is-hot" || tone === "is-watch";
}

function procedureLabel(row: QmoResourceTableRow, lang: Lang): string {
  return lang === "ar" ? row.procedureAr || row.procedure : row.procedure || row.procedureAr;
}

function allocationLabel(current: number | null | undefined, needed: number | null | undefined, lang: Lang): string {
  if (current == null && needed == null) return "-";
  if (current == null) return formatNumber(needed, lang);
  if (needed == null) return formatNumber(current, lang);
  return `${formatNumber(current, lang)}/${formatNumber(needed, lang)}`;
}

function cellBadge(cell: QmoResourceShiftCell, labels: typeof LABELS.ar | typeof LABELS.en): string {
  const tone = cellTone(cell);
  if (tone === "is-empty") return labels.noPlan;
  if (tone === "is-hot") return labels.gap;
  if (tone === "is-watch") return labels.review;
  return labels.ok;
}

function normaliseSearch(value: string | null | undefined): string {
  return (value ?? "").toLocaleLowerCase();
}

export function QmoResourceTable({ portCd, selectedDate, lang }: Props) {
  const labels = LABELS[lang];
  const [table, setTable] = useState<QmoResourceTableResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [directionFilter, setDirectionFilter] = useState<DirectionFilter>("all");
  const [shiftFilter, setShiftFilter] = useState<string>("all");
  const [pressureFilter, setPressureFilter] = useState<PressureFilter>("all");
  const [search, setSearch] = useState("");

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

  const shifts = useMemo(() => {
    const firstRow = table?.rows[0];
    return firstRow?.shifts ?? [];
  }, [table]);
  const updatedAt = useMemo(() => {
    if (!table?.sourceFreshness) return null;
    return Object.values(table.sourceFreshness).filter(Boolean).sort().at(-1) ?? null;
  }, [table]);
  const visibleShifts = useMemo(() => {
    if (shiftFilter === "all") return shifts;
    return shifts.filter((shift) => shift.shiftId === shiftFilter);
  }, [shiftFilter, shifts]);
  const filteredRows = useMemo(() => {
    const query = normaliseSearch(search.trim());
    return (table?.rows ?? []).filter((row) => {
      if (directionFilter !== "all" && directionKind(row) !== directionFilter) return false;
      const rowCells = row.shifts.filter((cell) => shiftFilter === "all" || cell.shiftId === shiftFilter);
      const hasAttention = rowCells.some(cellNeedsAttention);
      if (pressureFilter === "attention" && !hasAttention) return false;
      if (pressureFilter === "ok" && hasAttention) return false;
      if (query) {
        const haystack = [
          row.direction,
          row.directionAr,
          row.procedure,
          row.procedureAr,
          row.laneType,
        ].map(normaliseSearch).join(" ");
        if (!haystack.includes(query)) return false;
      }
      return true;
    });
  }, [directionFilter, pressureFilter, search, shiftFilter, table?.rows]);
  const hasActiveFilters =
    directionFilter !== "all" || shiftFilter !== "all" || pressureFilter !== "all" || search.trim().length > 0;
  const matrixRows = useMemo(() => (
    filteredRows.map((row) => {
      const cells = visibleShifts.map((shift) => (
        row.shifts.find((item) => item.shiftId === shift.shiftId) ?? {
          ...shift,
          recommendedLanes: null,
          currentLanes: null,
          extraLanes: null,
          recommendedEmployees: null,
          currentEmployees: null,
          extraEmployees: null,
          utilizationPct: null,
          status: null,
        }
      ));
      return {
        row,
        cells,
        needsAttention: cells.some(cellNeedsAttention),
      };
    })
  ), [filteredRows, visibleShifts]);
  const attentionCount = matrixRows.filter((item) => item.needsAttention).length;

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
      <div className="rased-qmo-table-meta">
        <span>
          {labels.date}: <strong>{table.date}</strong>
        </span>
        <span>
          {labels.freshness}: <strong>{formatFreshness(updatedAt, lang)}</strong>
        </span>
      </div>

      <div className="rased-qmo-filterbar" aria-label={lang === "ar" ? "\u0641\u0644\u0627\u062a\u0631 \u062c\u062f\u0648\u0644 \u0627\u0644\u0645\u0648\u0627\u0631\u062f" : "Resource table filters"}>
        <div className="rased-qmo-filter-group" role="radiogroup" aria-label={labels.direction}>
          {([
            ["all", labels.all],
            ["arrival", labels.arrival],
            ["departure", labels.departure],
          ] as Array<[DirectionFilter, string]>).map(([value, label]) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={directionFilter === value ? "true" : "false"}
              className={`rased-qmo-filter-chip ${directionFilter === value ? "is-active" : ""}`}
              onClick={() => setDirectionFilter(value)}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="rased-qmo-filter-group" role="radiogroup" aria-label={lang === "ar" ? "\u0627\u0644\u0645\u0646\u0627\u0648\u0628\u0629" : "Shift"}>
          <button
            type="button"
            role="radio"
            aria-checked={shiftFilter === "all" ? "true" : "false"}
            className={`rased-qmo-filter-chip ${shiftFilter === "all" ? "is-active" : ""}`}
            onClick={() => setShiftFilter("all")}
          >
            {labels.allShifts}
          </button>
          {shifts.map((shift) => (
            <button
              key={shift.shiftId}
              type="button"
              role="radio"
              aria-checked={shiftFilter === shift.shiftId ? "true" : "false"}
              className={`rased-qmo-filter-chip ${shiftFilter === shift.shiftId ? "is-active" : ""}`}
              onClick={() => setShiftFilter(shift.shiftId)}
            >
              {shiftLabel(shift, lang)}
            </button>
          ))}
        </div>

        <div className="rased-qmo-filter-group" role="radiogroup" aria-label={labels.pressure}>
          {([
            ["all", labels.all],
            ["attention", labels.needsAttention],
            ["ok", labels.ok],
          ] as Array<[PressureFilter, string]>).map(([value, label]) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={pressureFilter === value ? "true" : "false"}
              className={`rased-qmo-filter-chip ${pressureFilter === value ? "is-active" : ""}`}
              onClick={() => setPressureFilter(value)}
            >
              {label}
            </button>
          ))}
        </div>

        <label className="rased-qmo-search">
          <span className="sr-only">{labels.searchPlaceholder}</span>
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder={labels.searchPlaceholder}
          />
        </label>

        {hasActiveFilters ? (
          <button
            type="button"
            className="rased-qmo-clear"
            onClick={() => {
              setDirectionFilter("all");
              setShiftFilter("all");
              setPressureFilter("all");
              setSearch("");
            }}
          >
            {labels.clear}
          </button>
        ) : null}
      </div>

      {filteredRows.length === 0 ? (
        <div className="rased-resource-empty-state rased-resource-empty-state-compact" role="status">
          <strong>{labels.noMatches}</strong>
        </div>
      ) : (
        <div className="rased-qmo-matrix-wrap">
          <div className="rased-qmo-matrix-summary" aria-live="polite">
            <span>
              <strong>{formatNumber(matrixRows.length, lang)}</strong>
              {labels.procedures}
            </span>
            <span className={attentionCount > 0 ? "is-attention" : "is-stable"}>
              <strong>{formatNumber(attentionCount, lang)}</strong>
              {attentionCount > 0 ? labels.needsAttention : labels.stableRows}
            </span>
          </div>

          <div className="rased-qmo-matrix" role="table" aria-label={labels.plan}>
            <div className="rased-qmo-matrix-head" role="row">
              <span role="columnheader">{labels.procedure}</span>
              <span role="columnheader">{labels.plan}</span>
            </div>

            {matrixRows.map(({ row, cells, needsAttention }) => (
              <article
                key={`${row.direction}-${row.procedure}-${row.laneType ?? ""}`}
                className={`rased-qmo-matrix-row ${needsAttention ? "has-attention" : "is-stable"}`}
                role="row"
              >
                <div className="rased-qmo-row-info" role="cell">
                  <span className={`rased-qmo-direction-pill is-${directionKind(row) ?? "neutral"}`}>
                    {directionLabel(row, lang)}
                  </span>
                  <strong>{procedureLabel(row, lang)}</strong>
                  {row.laneType ? <span className="rased-qmo-lane-type-token">{row.laneType}</span> : null}
                </div>

                <div className="rased-qmo-shift-card-grid" role="cell">
                  {cells.map((cell) => {
                    const tone = cellTone(cell);
                    const needsAttentionCell = cellNeedsAttention(cell);
                    const lanesGap = laneGap(cell);
                    const employeesGap = employeeGap(cell);
                    return (
                      <div
                        key={`${row.direction}-${row.procedure}-${cell.shiftId}`}
                        className={`rased-qmo-shift-card ${tone}`}
                      >
                        <div className="rased-qmo-shift-card-head">
                          <span className="rased-qmo-shift-title">
                            <strong>{shiftLabel(cell, lang)}</strong>
                            {cell.timeRange ? <small>{cell.timeRange}</small> : null}
                          </span>
                          <em className={`rased-qmo-gap-badge ${needsAttentionCell ? "is-gap" : tone}`}>
                            {cellBadge(cell, labels)}
                          </em>
                        </div>
                        <div className="rased-qmo-resource-pair">
                          <span className={`rased-qmo-resource-token is-lane ${lanesGap > 0 ? "has-gap" : ""}`}>
                            <small>{labels.laneToken}</small>
                            <strong>{allocationLabel(cell.currentLanes, cell.recommendedLanes, lang)}</strong>
                            {lanesGap > 0 ? <b>{labels.gap} +{formatNumber(lanesGap, lang)}</b> : null}
                          </span>
                          <span className={`rased-qmo-resource-token is-employee ${employeesGap > 0 ? "has-gap" : ""}`}>
                            <small>{labels.employeeToken}</small>
                            <strong>{allocationLabel(cell.currentEmployees, cell.recommendedEmployees, lang)}</strong>
                            {employeesGap > 0 ? <b>{labels.gap} +{formatNumber(employeesGap, lang)}</b> : null}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </article>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
