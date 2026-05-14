"use client";

import { Fragment, useEffect, useMemo, useState } from "react";
import {
  fetchQmoResourceTable,
  type QmoResourceTableResponse,
  type QmoResourceTableRow,
  type QmoResourceShiftCell,
} from "@/lib/api/rased-api";

type Lang = "ar" | "en";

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
    direction: "\u0627\u062a\u062c\u0627\u0647 \u0627\u0644\u062d\u0631\u0643\u0629",
    procedure: "\u0627\u0644\u0625\u062c\u0631\u0627\u0621",
    lanes: "\u0645\u0633\u0627\u0631\u0627\u062a",
    employees: "\u0645\u0648\u0638\u0641\u0648\u0646",
    freshness: "\u0622\u062e\u0631 \u062a\u062d\u062f\u064a\u062b",
    date: "\u0627\u0644\u062a\u0627\u0631\u064a\u062e",
    arrival: "\u0642\u062f\u0648\u0645",
    departure: "\u0645\u063a\u0627\u062f\u0631\u0629",
    shift1: "\u0627\u0644\u0645\u0646\u0627\u0648\u0628\u0629 \u0627\u0644\u0623\u0648\u0644\u0649",
    shift2: "\u0627\u0644\u0645\u0646\u0627\u0648\u0628\u0629 \u0627\u0644\u062b\u0627\u0646\u064a\u0629",
    shift3: "\u0627\u0644\u0645\u0646\u0627\u0648\u0628\u0629 \u0627\u0644\u062b\u0627\u0644\u062b\u0629",
  },
  en: {
    loading: "Loading resource status...",
    missingTitle: "No resource status data for this port",
    missingBody: "Resource status data has not been uploaded yet. Update the data from the admin portal, then reopen Resource Status.",
    failedTitle: "Could not load Resource Status table",
    direction: "Direction",
    procedure: "Procedure",
    lanes: "Lanes",
    employees: "Employees",
    freshness: "Updated",
    date: "Date",
    arrival: "Arrival",
    departure: "Departure",
    shift1: "Shift 1",
    shift2: "Shift 2",
    shift3: "Shift 3",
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

function cellTone(cell: QmoResourceShiftCell): string {
  const util = cell.utilizationPct ?? 0;
  const status = (cell.status ?? "").toLowerCase();
  if (status.includes("critical") || status.includes("red") || util >= 90) return "is-hot";
  if (status.includes("warn") || status.includes("amber") || status.includes("yellow") || util >= 75) return "is-watch";
  if (cell.recommendedLanes == null && cell.recommendedEmployees == null) return "is-empty";
  return "is-ok";
}

function ResourceValue({
  cell,
  field,
  lang,
}: {
  cell: QmoResourceShiftCell;
  field: "recommendedLanes" | "recommendedEmployees";
  lang: Lang;
}) {
  return (
    <td className={`rased-qmo-number-cell ${cellTone(cell)}`}>
      <strong>{formatNumber(cell[field], lang)}</strong>
      {cell.utilizationPct != null ? (
        <span>{formatNumber(cell.utilizationPct, lang)}%</span>
      ) : null}
    </td>
  );
}

export function QmoResourceTable({ portCd, selectedDate, lang }: Props) {
  const labels = LABELS[lang];
  const [table, setTable] = useState<QmoResourceTableResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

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

  if (loading) {
    return <div className="rased-qmo-table-loading">{labels.loading}</div>;
  }

  if (error) {
    return (
      <div className="rased-resource-empty-state" role="status">
        <strong>{labels.failedTitle}</strong>
        <span>{error}</span>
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

      <div className="rased-qmo-table-scroll">
        <table className="rased-qmo-resource-table">
          <thead>
            <tr>
              <th rowSpan={2}>{labels.direction}</th>
              <th rowSpan={2}>{labels.procedure}</th>
              {shifts.map((shift) => (
                <th key={shift.shiftId} colSpan={2} className="rased-qmo-shift-head">
                  <span>{shiftLabel(shift, lang)}</span>
                  <small>{shift.timeRange}</small>
                </th>
              ))}
            </tr>
            <tr>
              {shifts.map((shift) => (
                <Fragment key={`${shift.shiftId}-subhead`}>
                  <th className="rased-qmo-subhead">{labels.lanes}</th>
                  <th className="rased-qmo-subhead">{labels.employees}</th>
                </Fragment>
              ))}
            </tr>
          </thead>
          <tbody>
            {table.rows.map((row) => (
              <tr key={`${row.direction}-${row.procedure}-${row.laneType ?? ""}`}>
                <td className="rased-qmo-direction-cell">{directionLabel(row, lang)}</td>
                <td className="rased-qmo-procedure-cell">
                  <strong>{row.procedureAr || row.procedure}</strong>
                  {row.laneType ? <span>{row.laneType}</span> : null}
                </td>
                {row.shifts.map((cell) => (
                  <Fragment key={`${row.direction}-${row.procedure}-${cell.shiftId}`}>
                    <ResourceValue cell={cell} field="recommendedLanes" lang={lang} />
                    <ResourceValue cell={cell} field="recommendedEmployees" lang={lang} />
                  </Fragment>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
