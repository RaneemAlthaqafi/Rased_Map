"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  downloadQmoRosterReport,
  fetchQmoRosterGrid,
  generateQmoRoster,
  type QmoRosterGridResponse,
  type QmoRosterShiftCode,
} from "@/lib/api/rased-api";

type Lang = "ar" | "en";

interface Props {
  portName: string;
  lang: Lang;
  canGenerate: boolean;
}

const LABELS = {
  ar: {
    month: "الشهر",
    generate: "توليد الجدول",
    generating: "جارٍ التوليد...",
    exportExcel: "تصدير إلى إكسل",
    exporting: "جارٍ التصدير...",
    employee: "الموظف",
    jobFamily: "العائلة الوظيفية",
    shift: "المناوبة",
    empty: "لا يوجد جدول مُولَّد لهذا الشهر بعد. اضغط \"توليد الجدول\".",
    loading: "جارٍ التحميل...",
    warningsHeading: "تنبيهات نقص التغطية",
    warningsEmpty: "لا يوجد نقص تغطية لهذا الشهر.",
    required: "المطلوب",
    available: "المتاح",
    gap: "النقص",
  },
  en: {
    month: "Month",
    generate: "Generate roster",
    generating: "Generating...",
    exportExcel: "Export to Excel",
    exporting: "Exporting...",
    employee: "Employee",
    jobFamily: "Job family",
    shift: "Shift",
    empty: "No roster generated for this month yet. Click \"Generate roster\".",
    loading: "Loading...",
    warningsHeading: "Coverage warnings",
    warningsEmpty: "No coverage shortfalls for this month.",
    required: "Required",
    available: "Available",
    gap: "Gap",
  },
} as const;

const CODE_CLASS: Record<QmoRosterShiftCode, string> = {
  D: "qmo-roster-cell-d",
  S: "qmo-roster-cell-s",
  N: "qmo-roster-cell-n",
  REST: "qmo-roster-cell-rest",
};

function defaultMonth(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}

function dayNumber(date: string): string {
  return date.slice(-2);
}

export function QmoShiftRosterTable({ portName, lang, canGenerate }: Props) {
  const L = LABELS[lang];
  const [month, setMonth] = useState(defaultMonth());
  const [grid, setGrid] = useState<QmoRosterGridResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!portName || !month) return;
    setLoading(true);
    setError(null);
    try {
      const data = await fetchQmoRosterGrid({ port_name: portName, month });
      setGrid(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [portName, month]);

  useEffect(() => {
    setGrid(null);
    void load();
  }, [load]);

  async function generate() {
    if (!portName || !month) return;
    setBusy(true);
    setError(null);
    try {
      await generateQmoRoster({ port_name: portName, month });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function exportExcel() {
    if (!portName || !month) return;
    setExporting(true);
    setError(null);
    try {
      await downloadQmoRosterReport({ port_name: portName, month }, lang);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setExporting(false);
    }
  }

  const shiftHoursLabel = useMemo(() => {
    if (!grid) return null;
    const fmt = (h: number) => `${String(h).padStart(2, "0")}:00`;
    return {
      D: `${fmt(grid.shiftHours["1"].start)}–${fmt(grid.shiftHours["1"].end)}`,
      S: `${fmt(grid.shiftHours["2"].start)}–${fmt(grid.shiftHours["2"].end)}`,
      N: `${fmt(grid.shiftHours["3"].start)}–${fmt(grid.shiftHours["3"].end)}`,
    };
  }, [grid]);

  if (!portName) return null;

  return (
    <div className="qmo-roster-table">
      <div className="qmo-detail-toolbar" style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
        <label>
          {L.month}
          <input type="month" value={month} onChange={(e) => setMonth(e.target.value)} />
        </label>
        {canGenerate && (
          <button type="button" disabled={busy || loading} onClick={generate}>
            {busy ? L.generating : L.generate}
          </button>
        )}
        {grid && grid.rows.length > 0 && (
          <button
            type="button"
            disabled={exporting || loading}
            onClick={exportExcel}
            style={{ marginInlineStart: "auto" }}
          >
            {exporting ? L.exporting : L.exportExcel}
          </button>
        )}
      </div>

      {error && <p className="qmo-error">{error}</p>}
      {loading && <p>{L.loading}</p>}

      {!loading && grid && grid.rows.length === 0 && <p className="qmo-empty-cell">{L.empty}</p>}

      {!loading && grid && grid.rows.length > 0 && (
        <>
          <div className="qmo-table-wrap" style={{ overflowX: "auto" }}>
            <table className="qmo-table qmo-roster-grid">
              <thead>
                <tr>
                  <th>{L.employee}</th>
                  <th>{L.jobFamily}</th>
                  <th>{L.shift}</th>
                  {grid.days.map((d) => (
                    <th key={d}>{dayNumber(d)}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {grid.rows.map((row) => (
                  <tr key={row.employeeCode}>
                    <th scope="row">{row.employeeCode}</th>
                    <td>{row.jobFamily}</td>
                    <td>
                      {shiftHoursLabel
                        ? row.assignedShift === 1
                          ? shiftHoursLabel.D
                          : row.assignedShift === 2
                            ? shiftHoursLabel.S
                            : shiftHoursLabel.N
                        : row.assignedShift}
                    </td>
                    {grid.days.map((d) => {
                      const code = row.cells[d] ?? "REST";
                      return (
                        <td key={d} className={CODE_CLASS[code]}>
                          {code === "REST" ? (lang === "ar" ? "راحة" : "R") : code}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <section className="qmo-capacity-settings">
            <div className="qmo-section-heading">
              <h2>{L.warningsHeading}</h2>
            </div>
            {grid.warnings.length === 0 ? (
              <p>{L.warningsEmpty}</p>
            ) : (
              <div className="qmo-table-wrap">
                <table className="qmo-table">
                  <thead>
                    <tr>
                      <th>{L.jobFamily}</th>
                      <th>{L.shift}</th>
                      <th>{lang === "ar" ? "التاريخ" : "Date"}</th>
                      <th>{L.required}</th>
                      <th>{L.available}</th>
                      <th>{L.gap}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {grid.warnings.map((w, idx) => (
                      <tr key={`${w.ruleId}-${w.date}-${idx}`}>
                        <td>{w.jobFamily}</td>
                        <td>{w.shift}</td>
                        <td>{w.date}</td>
                        <td>{w.required}</td>
                        <td>{w.available}</td>
                        <td>{w.gap}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
