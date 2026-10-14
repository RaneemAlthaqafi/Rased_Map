"use client";

import { QmoRosterRulesEditor } from "./QmoRosterRulesEditor";

import { Fragment, useCallback, useEffect, useMemo, useState, type CSSProperties } from "react";
import {
  downloadQmoRosterReport,
  fetchQmoRosterGrid,
  fetchQmoRosterRules,
  generateQmoRoster,
  type QmoRosterGridResponse,
  type QmoRosterRuleRow,
  type QmoRosterShiftCode,
} from "@/lib/api/rased-api";

type Lang = "ar" | "en";

interface Props {
  canEditSettings?: boolean;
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
    overlap: "متداخلة",
    overlapEmployees: "موظفو التداخل",
    baseShift: "الوردية الأساسية",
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
    overlap: "Overlap",
    overlapEmployees: "Overlap employees",
    baseShift: "Base shift",
  },
} as const;

const CODE_CLASS: Record<QmoRosterShiftCode, string> = {
  D: "qmo-roster-cell-d",
  S: "qmo-roster-cell-s",
  N: "qmo-roster-cell-n",
  REST: "qmo-roster-cell-rest",
};

const SHIFT_TIME: Record<Exclude<QmoRosterShiftCode, "REST">, string> = {
  D: "07:00", S: "15:00", N: "23:00",
};

function calendarCell(cells: Record<string, QmoRosterShiftCode>, restDayOrdinals: Record<string, number> | undefined, statuses: Record<string, string> | undefined, days: string[], index: number): string {
  const status = statuses?.[days[index]];
  if (status?.startsWith("OVERLAP:")) {
    const [, start, end] = status.split(":");
    return `${start.padStart(2, "0")}:00–${end.padStart(2, "0")}:00`;
  }
  if (status === "COMP_REST") return "CR";
  const code = cells[days[index]] ?? "REST";
  if (code !== "REST") {
    if (status?.startsWith("OVERTIME:")) return `${SHIFT_TIME[code]} + OT${status.split(":")[1]}`;
    return `${SHIFT_TIME[code]}${status === "RECALLED" ? "*" : ""}`;
  }
  const ordinal = restDayOrdinals?.[days[index]];
  return ordinal !== undefined && Number.isInteger(ordinal) && ordinal > 0 ? String(ordinal) : "R";
}

// Fixed, distinguishable palette so each job family gets a stable color.
// Assigned by order of first appearance, not hashed -- keeps colors stable
// across re-renders without needing to hardcode job family names (they're
// free text set by the business, see QMORosterRule.job_family).
const FAMILY_PALETTE = [
  "#4fd1c5", "#f6ad55", "#b794f4", "#68d391",
  "#fc8181", "#63b3ed", "#f6e05e", "#ed64a6",
];

function familyColorMap(jobFamilies: string[]): Map<string, string> {
  const map = new Map<string, string>();
  let next = 0;
  for (const family of jobFamilies) {
    if (!map.has(family)) {
      map.set(family, FAMILY_PALETTE[next % FAMILY_PALETTE.length]);
      next += 1;
    }
  }
  return map;
}

function defaultMonth(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}

function dayNumber(date: string): string {
  return date.slice(-2);
}

export function QmoShiftRosterTable({ portName, lang, canGenerate, canEditSettings = false }: Props) {
  const L = LABELS[lang];
  const [month, setMonth] = useState(defaultMonth());
  const [grid, setGrid] = useState<QmoRosterGridResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rules, setRules] = useState<QmoRosterRuleRow[]>([]);
  const [summaryDate, setSummaryDate] = useState("");
  const [settingsPending, setSettingsPending] = useState(false);
  const [rosterVersion, setRosterVersion] = useState<"legacy" | "overlap_v2">("overlap_v2");

  const load = useCallback(async () => {
    if (!portName || !month) return;
    setLoading(true);
    setError(null);
    try {
      const [data, rosterRules] = await Promise.all([
        fetchQmoRosterGrid({ port_name: portName, month }),
        fetchQmoRosterRules({ port_name: portName }),
      ]);
      setGrid(data);
      setRules(rosterRules);
      setSummaryDate(current => data.days.includes(current) ? current : data.days[0] ?? "");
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
      await generateQmoRoster({ port_name: portName, month, version: rosterVersion });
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

  // Rows arrive from the backend already ordered by job_family (see
  // get_roster_grid's query order_by), so grouping here just has to detect
  // where one family's block ends and the next begins -- no re-sorting.
  const familyColors = useMemo(
    () => familyColorMap(grid?.rows.map((r) => r.jobFamily) ?? []),
    [grid],
  );

  const staffingReady = !loading && !error && rules.length > 0 && rules.every(row => row.totalEmployees != null);

  const overlapCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const row of grid?.rows ?? []) {
      for (const [day, status] of Object.entries(row.cellStatuses ?? {})) {
        if (status.startsWith("OVERLAP:")) {
          const key = `${row.ruleId}:${day}`;
          counts.set(key, (counts.get(key) ?? 0) + 1);
        }
      }
    }
    return counts;
  }, [grid]);

  if (!portName) return null;

  return (
    <div className="qmo-roster-table">
      <QmoRosterRulesEditor key={portName} portName={portName} lang={lang} canEdit={canEditSettings} onSettingsSaved={load} onPendingChange={setSettingsPending} />
      {!loading && !error && !staffingReady && <div className="qmo-roster-upload-needed" role="alert">
        <strong>{lang === "ar" ? "الخطوة التالية: استكمال بيانات الموظفين" : "Next step: complete employee staffing"}</strong>
        <p>{lang === "ar" ? "إجمالي الموظفين غير مكتمل. يمكن للمشرف إدخاله عبر «تعديل» أعلاه أو رفع CSV يتضمن Total Employees. النتائج القديمة مخفية حتى تكتمل البيانات." : "Total Employees is missing. Admins can enter it using Edit above or upload CSV including Total Employees. Previous results are hidden until staffing is complete."}</p>
        {canEditSettings ? <button type="button" onClick={() => { const input = document.getElementById("roster-csv-file"); input?.scrollIntoView({ behavior: "smooth", block: "center" }); input?.focus(); }}>{lang === "ar" ? "تحميل ملف CSV هنا" : "Load CSV on this page"}</button> : <p>{lang === "ar" ? "اطلب من المشرف تحديث ملف الموظفين." : "Ask your administrator to update the employee file."}</p>}
      </div>}
      <h3 className="qmo-roster-step">{lang === "ar" ? "٣. اختيار الشهر وتوليد الجدول" : "3. Select the month and generate"}</h3>
      <div className="qmo-detail-toolbar qmo-roster-controls">
        <label>
          {L.month}
          <input type="month" value={month} onChange={(e) => setMonth(e.target.value)} />
        </label>
        <label>
          {lang === "ar" ? "طريقة التوزيع" : "Distribution method"}
          <select value={rosterVersion} onChange={(e) => setRosterVersion(e.target.value as "legacy" | "overlap_v2")}>
            <option value="overlap_v2">{lang === "ar" ? "ورديات متداخلة حسب الذروة" : "Peak overlap shifts"}</option>
            <option value="legacy">{lang === "ar" ? "الجدول السابق" : "Legacy roster"}</option>
          </select>
        </label>
        {canGenerate && (
          <button type="button" disabled={busy || !staffingReady || settingsPending} onClick={generate}>
            {busy ? L.generating : L.generate}
          </button>
        )}
        {staffingReady && grid && grid.rows.length > 0 && (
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

      {staffingReady && grid && grid.rows.length === 0 && <p className="qmo-empty-cell">{L.empty}</p>}

      {staffingReady && grid && grid.rows.length > 0 && (
        <>
          {!!grid.dailySummary?.length && <div className="qmo-table-wrap">
            <label className="qmo-roster-summary-date">{lang === "ar" ? "ملخص التغطية اليومية" : "Daily coverage summary"} <select value={summaryDate} onChange={e => setSummaryDate(e.target.value)}>{grid.days.map(day => <option key={day} value={day}>{day}</option>)}</select></label>
            <table className="qmo-table"><thead><tr>{(grid.version === "overlap_v2" ? (lang === "ar" ? ["نوع المسار / الدور", "الإجمالي", "راحة دورية", "المتاح", "موظفو التداخل", "احتياج توقع راصد", "الفائض", "العجز"] : ["Lane / Role", "Total", "Scheduled rest", "Available", "Overlap employees", "Rased forecast required", "Surplus", "Shortage"]) : (lang === "ar" ? ["نوع المسار / الدور", "الإجمالي", "راحة دورية", "المتاح", "وقت إضافي", "احتياج توقع راصد", "الفائض", "العجز"] : ["Lane / Role", "Total", "Scheduled rest", "Available", "Overtime", "Rased forecast required", "Surplus", "Shortage"])).map(label => <th key={label}>{label}</th>)}</tr></thead><tbody>{grid.dailySummary.filter(row => row.date === summaryDate).map(row => <tr key={row.ruleId}><td>{row.laneType === "Cargo" ? (lang === "ar" ? "شاحنات" : "Cargo") : (lang === "ar" ? "مركبات" : "Passenger")} · {row.jobFamily}</td><td>{row.totalEmployees}</td><td>{row.resting}</td><td>{row.available}</td>{grid.version === "overlap_v2" ? <td><strong className="qmo-overlap-count">{overlapCounts.get(`${row.ruleId}:${row.date}`) ?? 0}</strong></td> : <td>{row.overtime ?? 0}</td>}<td>{row.minimum}</td><td>{row.surplus}</td><td>{row.shortage}</td></tr>)}</tbody></table>
          </div>}
          <div className="qmo-table-wrap" style={{ overflowX: "auto" }}>
            {grid.version === "overlap_v2" ? <div className="qmo-roster-legend" role="note"><span className="qmo-overlap-swatch" aria-hidden="true" /><div><strong>{lang === "ar" ? "وردية متداخلة لتغطية الذروة" : "Peak coverage overlap shift"}</strong><p>{lang === "ar" ? "وقت عمل متواصل لمدة 8 ساعات لموظف فائض، بحد أقصى 25٪ من أيام عمله المجدولة، دون وقت إضافي أو استدعاء من الراحة. تبقى الوردية الأساسية ظاهرة في عمودها." : "A continuous 8-hour schedule for a surplus employee, capped at 25% of their scheduled workdays—no overtime or rest recall. The employee’s base shift remains visible in its column."}</p></div></div> : <p>{lang === "ar" ? "OT وردية إضافية · * استدعاء من الراحة · CR راحة تعويضية" : "OT Additional shift · * Recalled from rest · CR Compensatory rest"}</p>}
            <table className="qmo-table qmo-roster-grid">
              <thead>
                <tr>
                  <th>{L.employee}</th>
                  <th>{L.jobFamily}</th>
                  <th>{grid.version === "overlap_v2" ? L.baseShift : L.shift}</th>
                  {grid.days.map((d) => (
                    <th key={d}>{dayNumber(d)}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {grid.rows.map((row, idx) => {
                  const color = familyColors.get(row.jobFamily) ?? "transparent";
                  const isNewGroup = idx === 0 || grid.rows[idx - 1].jobFamily !== row.jobFamily;
                  return (
                    <Fragment key={row.employeeCode}>
                      {isNewGroup && (
                        <tr className="qmo-roster-group-row">
                          <th colSpan={3 + grid.days.length} style={{ textAlign: "start" }}>
                            <span className="qmo-roster-family-badge">
                              <span className="qmo-roster-family-dot" style={{ background: color }} />
                              {row.jobFamily}
                            </span>
                          </th>
                        </tr>
                      )}
                      <tr>
                        <th
                          scope="row"
                          data-family={row.jobFamily}
                          style={{ "--roster-family-color": color } as CSSProperties}
                        >
                          {row.employeeCode}
                        </th>
                        <td>
                          <span className="qmo-roster-family-badge">
                            <span className="qmo-roster-family-dot" style={{ background: color }} />
                            {row.jobFamily}
                          </span>
                        </td>
                        <td>
                          <bdi className="qmo-roster-time" dir="ltr">{shiftHoursLabel
                            ? (row.baseAssignedShift ?? row.assignedShift) === 1
                              ? shiftHoursLabel.D
                              : (row.baseAssignedShift ?? row.assignedShift) === 2
                                ? shiftHoursLabel.S
                                : shiftHoursLabel.N
                            : (row.baseAssignedShift ?? row.assignedShift)}</bdi>
                        </td>
                        {grid.days.map((d, dayIndex) => {
                          const code = row.cells[d] ?? "REST";
                          const status = row.cellStatuses?.[d];
                          const isOverlap = status?.startsWith("OVERLAP:") ?? false;
                          return (
                            <td key={d} className={`${CODE_CLASS[code]}${isOverlap ? " qmo-roster-cell-overlap" : ""}`} title={isOverlap ? (lang === "ar" ? `وردية متداخلة؛ الوردية الأساسية ${row.baseAssignedShift ?? row.assignedShift}` : `Overlap shift; base shift ${row.baseAssignedShift ?? row.assignedShift}`) : undefined}>
                              {isOverlap ? <span className="qmo-overlap-cell"><span className="qmo-overlap-badge">{L.overlap}</span><bdi className="qmo-roster-time" dir="ltr">{calendarCell(row.cells, row.restDayOrdinals, row.cellStatuses, grid.days, dayIndex)}</bdi></span> : <bdi className="qmo-roster-time" dir="ltr">{calendarCell(row.cells, row.restDayOrdinals, row.cellStatuses, grid.days, dayIndex)}</bdi>}
                            </td>
                          );
                        })}
                      </tr>
                    </Fragment>
                  );
                })}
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
