"use client";

import { useCallback, useEffect, useState } from "react";
import { createRosterOnlyEmployee, fetchQmoRosterPortSettings, fetchQmoRosterRules, uploadRosterCsv, updateQmoRosterRule, updateBaselineEmployee, updateQmoRosterPortSettings, type QmoRosterRuleRow } from "@/lib/api/rased-api";

interface Props {
  portName: string;
  lang: "ar" | "en";
  canEdit: boolean;
  onSettingsSaved?: () => void;
  onPendingChange?: (pending: boolean) => void;
}

export function QmoRosterRulesEditor({ portName, lang, canEdit, onSettingsSaved, onPendingChange }: Props) {
  const t = (ar: string, en: string) => lang === "ar" ? ar : en;
  const [csvFile, setCsvFile] = useState<File | null>(null);
  const [editing, setEditing] = useState<number | null>(null);
  const [adding, setAdding] = useState(false);
  const [newRole, setNewRole] = useState({ lane_type: "Passenger" as "Passenger" | "Cargo", job_family: "", shift_1: "", shift_2: "", shift_3: "", total_employees: "", productivity_per_hour: "" });
  const [draft, setDraft] = useState({ shift_1: "", shift_2: "", shift_3: "", total_employees: "", productivity_per_hour: "" });
  const [rows, setRows] = useState<QmoRosterRuleRow[]>([]);
  const [cycle, setCycle] = useState({ workDays: 12, restDays: 6, rotationPattern: "fixed", cycleStartDate: "2026-01-01" });
  const [saved, setSaved] = useState({ workDays: 12, restDays: 6, rotationPattern: "fixed", cycleStartDate: "2026-01-01" });
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [employees, settings] = await Promise.all([fetchQmoRosterRules({ port_name: portName }), fetchQmoRosterPortSettings(portName)]);
      setRows(employees);
      const normalized = { ...settings, rotationPattern: settings.rotationPattern ?? "fixed", cycleStartDate: settings.cycleStartDate ?? "2026-01-01" };
      setCycle(normalized);
      setSaved(normalized);
    } catch (err) { setError(err instanceof Error ? err.message : String(err)); }
    finally { setLoading(false); }
  }, [portName]);
  useEffect(() => { setRows([]); setMessage(null); void load(); }, [load]);
  const valid = /^\d{4}-\d{2}-\d{2}$/.test(cycle.cycleStartDate) && [cycle.workDays, cycle.restDays].every(value => Number.isInteger(value) && value >= 1 && value <= 365);
  const changed = cycle.rotationPattern !== saved.rotationPattern || cycle.cycleStartDate !== saved.cycleStartDate || cycle.workDays !== saved.workDays || cycle.restDays !== saved.restDays;
  useEffect(() => { onPendingChange?.(editing != null || adding || csvFile != null || changed || busy); }, [editing, adding, csvFile, changed, busy, onPendingChange]);
  async function save() {
    if (!valid) return;
    setBusy(true); setError(null); setMessage(null);
    try {
      const result = await updateQmoRosterPortSettings(portName, { work_days: cycle.workDays, rest_days: cycle.restDays, rotation_pattern: cycle.rotationPattern, cycle_start_date: cycle.cycleStartDate });
      setSaved({ ...cycle, ...result });
      setMessage(t("تم حفظ النمط. أعد توليد الجدول لتطبيقه.", "Work pattern saved. Generate the roster again to apply it."));
      onSettingsSaved?.();
    } catch (err) { setError(err instanceof Error ? err.message : String(err)); }
    finally { setBusy(false); }
  }
  async function saveGroupPattern(row: QmoRosterRuleRow, pattern: string) {
    setBusy(true); setError(null);
    try {
      await updateQmoRosterRule(row.id, { rotation_pattern: pattern });
      await load(); onSettingsSaved?.();
      setMessage(t("تم حفظ نمط المجموعة. أعد توليد الجدول.", "Group pattern saved. Generate the roster again."));
    } catch (err) { setError(err instanceof Error ? err.message : String(err)); }
    finally { setBusy(false); }
  }
  const staffingFields = [
    ["shift_1", t("الوردية الأولى", "Shift 1")],
    ["shift_2", t("الوردية الثانية", "Shift 2")],
    ["shift_3", t("الوردية الثالثة", "Shift 3")],
    ["total_employees", t("إجمالي الموظفين", "Total employees")],
    ["productivity_per_hour", t("الإنتاجية/ساعة", "Productivity/hr")],
  ] as const;
  function staffingCoverage(row: QmoRosterRuleRow) {
    const required = row.shift1Min + row.shift2Min + row.shift3Min;
    const cycleDays = saved.workDays + saved.restDays;
    const minimumTotal = [row.shift1Min, row.shift2Min, row.shift3Min]
      .reduce((sum, count) => sum + Math.ceil(count * cycleDays / saved.workDays), 0);
    const relief = row.totalEmployees == null ? null : row.totalEmployees - required;
    return { required, minimumTotal, relief, shortage: row.totalEmployees == null ? null : Math.max(0, minimumTotal - row.totalEmployees) };
  }
  function edit(row: QmoRosterRuleRow) {
    setEditing(row.employeeId); setError(null); setMessage(null);
    setDraft({ shift_1: String(row.shift1Min), shift_2: String(row.shift2Min), shift_3: String(row.shift3Min), total_employees: row.totalEmployees == null ? "" : String(row.totalEmployees), productivity_per_hour: row.productivityPerHour == null ? "" : String(row.productivityPerHour) });
  }
  const validStaffing = staffingFields.every(([key]) => draft[key].trim() !== "" && Number.isFinite(Number(draft[key])) && (key === "productivity_per_hour" ? Number(draft[key]) > 0 : Number.isInteger(Number(draft[key])) && Number(draft[key]) >= 0))
    && Number(draft.total_employees) >= Number(draft.shift_1) + Number(draft.shift_2) + Number(draft.shift_3);
  const validNewRole = newRole.job_family.trim() !== "" && staffingFields.every(([key]) => newRole[key].trim() !== "" && Number.isFinite(Number(newRole[key])) && (key === "productivity_per_hour" ? Number(newRole[key]) > 0 : Number.isInteger(Number(newRole[key])) && Number(newRole[key]) >= 0))
    && Number(newRole.total_employees) >= Number(newRole.shift_1) + Number(newRole.shift_2) + Number(newRole.shift_3);
  async function addRole() {
    if (!validNewRole) return;
    setBusy(true); setError(null); setMessage(null);
    try {
      await createRosterOnlyEmployee({
        port_name: portName, lane_type: newRole.lane_type, job_family: newRole.job_family.trim(),
        shift_1: Number(newRole.shift_1), shift_2: Number(newRole.shift_2), shift_3: Number(newRole.shift_3),
        total_employees: Number(newRole.total_employees), productivity_per_hour: Number(newRole.productivity_per_hour),
      });
      setAdding(false);
      setNewRole({ lane_type: "Passenger", job_family: "", shift_1: "", shift_2: "", shift_3: "", total_employees: "", productivity_per_hour: "" });
      await load(); onSettingsSaved?.();
      setMessage(t("تمت إضافة الدور إلى جدول المناوبات فقط، دون إضافة مرحلة أو مسار إلى QMO.", "Role added to the shift roster only; no QMO stage or lane was added."));
    } catch (err) { setError(err instanceof Error ? err.message : String(err)); }
    finally { setBusy(false); }
  }
  async function saveEmployee() {
    if (editing == null || !validStaffing) return;
    setBusy(true); setError(null); setMessage(null);
    try {
      await updateBaselineEmployee(editing, {
        shift_1: Number(draft.shift_1), shift_2: Number(draft.shift_2), shift_3: Number(draft.shift_3),
        total_employees: Number(draft.total_employees), productivity_per_hour: Number(draft.productivity_per_hour),
      });
      setEditing(null);
      await load();
      onSettingsSaved?.();
      setMessage(t("تم حفظ بيانات الموظفين. أعد حساب QMO وتوليد جدول المناوبات.", "Employee staffing saved. Recalculate QMO and generate the roster again."));
    } catch (err) { setError(err instanceof Error ? err.message : String(err)); }
    finally { setBusy(false); }
  }
  async function previewCsv(file: File) {
    setError(null); setMessage(null);
    if (!file.name.toLowerCase().endsWith(".csv") || file.size > 10 * 1024 * 1024) {
      setError(t("اختر ملف CSV لا يتجاوز 10 ميجابايت.", "Choose a CSV file no larger than 10 MB.")); return;
    }
    setBusy(true);
    try {
      const result = await uploadRosterCsv(portName, file);
      setRows(current => current.map(row => {
        const imported = result.rows.find(item => item.lane_type === row.laneType && item.job_family === row.jobFamily);
        return imported ? { ...row, shift1Min: imported.shift_1_min, shift2Min: imported.shift_2_min, shift3Min: imported.shift_3_min, totalEmployees: imported.total_employees, productivityPerHour: imported.productivity_per_hour } : row;
      }));
      setCycle(current => ({ ...current, workDays: result.workDays, restDays: result.restDays }));
      setCsvFile(file);
    } catch (err) { setError(err instanceof Error ? err.message : String(err)); }
    finally { setBusy(false); }
  }
  async function saveCsv() {
    if (!csvFile) return;
    setBusy(true); setError(null);
    try {
      await uploadRosterCsv(portName, csvFile, false);
      setCsvFile(null);
      await load();
      onSettingsSaved?.();
      setMessage(t("تم حفظ بيانات CSV ونمط العمل. يمكنك الآن توليد الجدول.", "CSV staffing and work pattern saved. You can now generate the roster."));
    } catch (err) { setError(err instanceof Error ? err.message : String(err)); }
    finally { setBusy(false); }
  }
  async function cancelCsv() { setCsvFile(null); setMessage(null); await load(); }
  function downloadCsv() {
    const cells = (values: (string | number | null)[]) => values.map(value => '"' + String(value ?? "").replaceAll('"', '""') + '"').join(",");
    const content = [cells(["Port Name", "Lane Type (Trucks / Passenger Vehicles)", "Employee Roles", "Shift 1", "Shift 2", "Shift 3", "Total Employees", "Productivity per Hour", "Work Days", "Rest Days"]), ...rows.map(row => cells([portName, row.laneType, row.jobFamily, row.shift1Min, row.shift2Min, row.shift3Min, row.totalEmployees, row.productivityPerHour, saved.workDays, saved.restDays]))].join("\r\n");
    const url = URL.createObjectURL(new Blob(["\uFEFF" + content], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a"); link.href = url; link.download = "roster_staffing.csv"; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return <section className="qmo-capacity-settings" aria-busy={loading}>
    <div className="qmo-section-heading"><div>
      <h2>{t("١. مراجعة بيانات الموظفين", "1. Review employee staffing")} — {portName}</h2>
      <p>{t("هذه القيم محفوظة في جدول الموظفين. يمكن للمشرف تعديلها هنا أو رفع CSV. إجمالي الموظفين يشمل أيام الراحة.", "These values are saved in the employee table. Admins can edit them here or upload CSV. Total employees includes staff on scheduled rest.")}</p>
    </div></div>
    {canEdit && <div className="qmo-roster-csv">
      <div className="qmo-detail-toolbar qmo-roster-controls">
        <button type="button" disabled={busy || loading || editing != null || adding || changed || csvFile != null} onClick={() => setAdding(true)}>{t("إضافة دور للجدول فقط", "Add roster-only role")}</button>
        <label htmlFor="roster-csv-file">{t("تحميل CSV لهذا المنفذ", "Load CSV for this port")}
          <input id="roster-csv-file" type="file" accept=".csv,text/csv" disabled={busy || loading || editing != null || adding || changed || csvFile != null} onChange={event => { const file = event.target.files?.[0]; event.target.value = ""; if (file) void previewCsv(file); }} />
        </label>
        <button type="button" onClick={downloadCsv} disabled={busy || loading || editing != null || adding || csvFile != null || changed}>{t("تنزيل بيانات المنفذ CSV", "Download port CSV")}</button>
      </div>
      <p>{t("الملف يحدّث الصفوف المطابقة لهذا المنفذ فقط. الصفوف غير المذكورة تبقى كما هي. أضف Work Days وRest Days بنفس القيم لكل الصفوف. تُعرض معاينة قبل الحفظ.", "The file updates matching rows for this port only; omitted rows stay unchanged. Include Work Days and Rest Days with the same values on every row. Loading previews changes before saving.")}</p>
      {csvFile && <div className="qmo-roster-csv-preview" role="status">
        <strong>{t("معاينة غير محفوظة:", "Unsaved CSV preview:")} {csvFile.name}</strong>
        <p>{t("راجع القيم في الجدول أدناه. الحفظ يحدّث بيانات الموظفين المعتمدة ونمط العمل معًا، ويزيل النتائج السابقة لهذا المنفذ. احفظ ثم استخدم تعديل لإجراء تغييرات إضافية.", "Review the table below. Saving updates baseline staffing and the work pattern together, and clears previous results for this port. Save first, then use Edit for further changes.")}</p>
        <div className="qmo-employee-actions"><button type="button" disabled={busy} onClick={saveCsv}>{t("حفظ بيانات CSV", "Save CSV changes")}</button><button type="button" disabled={busy} onClick={cancelCsv}>{t("إلغاء CSV", "Discard CSV preview")}</button></div>
      </div>}
    </div>}
    {adding && <div className="qmo-roster-csv-preview" role="group" aria-label={t("إضافة دور للجدول فقط", "Add roster-only role")}>
      <strong>{t("دور خاص بجدول المناوبات — لن يُضاف إلى مراحل أو مسارات QMO", "Shift-roster-only role — it will not be added to QMO stages or lanes")}</strong>
      <div className="qmo-detail-toolbar qmo-roster-controls">
        <label>{t("فئة الموظفين", "Employee category")}<select value={newRole.lane_type} disabled={busy} onChange={e => setNewRole(current => ({ ...current, lane_type: e.target.value as "Passenger" | "Cargo" }))}><option value="Passenger">{t("مركبات", "Passenger")}</option><option value="Cargo">{t("شاحنات", "Cargo")}</option></select></label>
        <label>{t("الدور الوظيفي", "Employee role")}<input value={newRole.job_family} disabled={busy} onChange={e => setNewRole(current => ({ ...current, job_family: e.target.value }))} /></label>
        {staffingFields.map(([key, label]) => <label key={key}>{label}<input type="number" min={key === "productivity_per_hour" ? 0.01 : 0} step={key === "productivity_per_hour" ? "any" : 1} value={newRole[key]} disabled={busy} onChange={e => setNewRole(current => ({ ...current, [key]: e.target.value }))} /></label>)}
      </div>
      <div className="qmo-employee-actions"><button type="button" disabled={busy || !validNewRole} onClick={addRole}>{t("إضافة إلى الجدول", "Add to roster")}</button><button type="button" disabled={busy} onClick={() => setAdding(false)}>{t("إلغاء", "Cancel")}</button></div>
    </div>}
    {editing != null && <p role="status">{t("التعديل يحدّث البيانات المعتمدة لهذا الدور. الأعداد صحيحة وغير سالبة، والإجمالي لا يقل عن مجموع الورديات، والإنتاجية أكبر من صفر.", "Saving updates approved staffing for this role. Counts must be nonnegative whole numbers, total must cover all shifts, and productivity must be positive.")}</p>}
    <p>{t(`احتساب التغطية حسب النمط المحفوظ ${saved.workDays}/${saved.restDays}: الحد الأدنى مع الراحة = مجموع تقريب (حد كل وردية × أيام الدورة ÷ أيام العمل) للأعلى. أفراد الفريق نفسه يرتاحون ويعودون معًا.`, `Coverage uses the saved ${saved.workDays}/${saved.restDays} pattern: minimum including rest is the sum of ceil(each shift minimum × cycle days ÷ work days). Members of each team rest and return together.`)}</p>
    {loading ? <p>{t("جارٍ التحميل...", "Loading...")}</p> : <div className="qmo-table-wrap"><table className="qmo-table">
      <thead><tr>{[t("نوع المسار", "Lane type"), t("العائلة الوظيفية", "Employee role"), t("الحد الأدنى — الوردية الأولى", "Minimum — Shift 1"), t("الحد الأدنى — الوردية الثانية", "Minimum — Shift 2"), t("الحد الأدنى — الوردية الثالثة", "Minimum — Shift 3"), t("إجمالي الموظفين", "Total employees"), t("الإنتاجية/ساعة", "Productivity/hr"), t("المطلوب للعمل", "Required working"), t("الحد الأدنى مع الراحة", "Minimum including rest"), t("فريق التغطية/الراحة", "Relief/rest pool"), t("وردية الذروة", "Peak shift"), t("نمط المجموعة", "Group pattern")].map(label => <th key={label}>{label}</th>)}{canEdit && <th>{t("الإجراءات", "Actions")}</th>}</tr></thead>
      <tbody>{rows.map(row => { const coverage = staffingCoverage(row); return <tr key={row.id}>
        <td>{row.laneType === "Cargo" ? t("شاحنات", "Cargo") : t("مركبات", "Passenger")}</td><td>{row.jobFamily}</td>
        {staffingFields.map(([key, label], index) => <td key={key}>
          {editing === row.employeeId ? <input aria-label={`${label} — ${row.laneType} / ${row.jobFamily}`} className="qmo-employee-input" type="number" min={key === "productivity_per_hour" ? 0.01 : 0} step={key === "productivity_per_hour" ? "any" : 1} disabled={busy} value={draft[key]} onChange={event => setDraft(current => ({ ...current, [key]: event.target.value }))} /> : ([row.shift1Min, row.shift2Min, row.shift3Min, row.totalEmployees, row.productivityPerHour][index] ?? t("غير مرفوع", "Not uploaded"))}
        </td>)}
        <td>{coverage.required}</td><td>{coverage.minimumTotal}</td><td>{coverage.relief == null ? t("غير مرفوع", "Not uploaded") : coverage.shortage ? t(`نقص ${coverage.shortage}`, `Short ${coverage.shortage}`) : coverage.relief}</td>
        <td>{row.peakShift}{row.peakShiftSource === "default" ? t(" (لا توجد توقعات)", " (no forecast)") : ""}</td>
        <td><select aria-label={`${t("نمط المجموعة", "Group pattern")} — ${row.laneType} / ${row.jobFamily}`} value={row.rotationPattern ?? "inherit"} disabled={!canEdit || busy || loading || changed || csvFile != null || editing != null} onChange={e => void saveGroupPattern(row, e.target.value)}>
          <option value="inherit">{t("نمط المنفذ", "Port default")}</option><option value="fixed">{t("ثابتة", "Fixed shift")}</option><option value="rotate_after_rest">{t("تدوير بعد الراحة", "Rotate after rest")}</option>
        </select></td>
        {canEdit && <td className="qmo-employee-actions">{editing === row.employeeId ? <>
          <button type="button" disabled={busy || !validStaffing} onClick={saveEmployee}>{t("حفظ الموظفين", "Save staffing")}</button>
          <button type="button" disabled={busy} onClick={() => { setEditing(null); setError(null); }}>{t("إلغاء", "Cancel")}</button>
        </> : <button type="button" disabled={busy || changed || csvFile != null || editing != null} onClick={() => edit(row)}>{t("تعديل", "Edit")}</button>}</td>}
      </tr>})}{rows.length === 0 && <tr><td colSpan={canEdit ? 13 : 12}>{t("ارفع ملف الموظفين لهذا المنفذ أولًا.", "Upload employees for this port first.")}</td></tr>}</tbody>
    </table></div>}
    <h3>{t("٢. نمط العمل لهذا المنفذ", "2. Work pattern for this port")}</h3>
    <div className="qmo-detail-toolbar qmo-roster-controls">
      <label>{t("نمط توزيع الورديات", "Shift pattern")}<select aria-label={t("نمط توزيع الورديات", "Shift pattern")} value={cycle.rotationPattern} disabled={!canEdit || busy || loading || editing != null || adding || csvFile != null} onChange={e => setCycle(current => ({ ...current, rotationPattern: e.target.value }))}>
        <option value="fixed">{t("وردية ثابتة", "Fixed shift")}</option><option value="rotate_after_rest">{t("تدوير الفرق بعد الراحة", "Rotate teams after rest")}</option>
      </select></label>
      <label>{t("تاريخ مرجع الدورة", "Cycle reference date")}<input type="date" aria-label={t("تاريخ مرجع الدورة", "Cycle reference date")} value={cycle.cycleStartDate} disabled={!canEdit || busy || loading || editing != null || csvFile != null} onChange={e => setCycle(current => ({ ...current, cycleStartDate: e.target.value }))} /></label>
      <label>{t("أيام العمل المتتالية", "Consecutive work days")}<input aria-label={t("أيام العمل المتتالية", "Consecutive work days")} type="number" min={1} max={365} step={1} value={cycle.workDays} disabled={!canEdit || busy || loading || editing != null || csvFile != null} onChange={e => setCycle(current => ({ ...current, workDays: Number(e.target.value) }))} /></label>
      <label>{t("أيام الراحة المتتالية", "Consecutive rest days")}<input aria-label={t("أيام الراحة المتتالية", "Consecutive rest days")} type="number" min={1} max={365} step={1} value={cycle.restDays} disabled={!canEdit || busy || loading || editing != null || csvFile != null} onChange={e => setCycle(current => ({ ...current, restDays: Number(e.target.value) }))} /></label>
      {canEdit && <button type="button" disabled={!valid || !changed || busy || loading || editing != null || adding || csvFile != null} onClick={save}>{t("حفظ نمط العمل", "Save work pattern")}</button>}
      <span>{t("النمط المحفوظ:", "Saved pattern:")} {saved.workDays}/{saved.restDays}</span>
    </div>
    <p>{t("التاريخ يحدد بداية عمل الفريق أ؛ الفريقان ب وج متقدمان بثلث وثلثي الدورة. في التدوير تتغير الوردية بعد الراحة: صباحية ← مسائية ← ليلية. تُطبق الإعدادات افتراضيًا على مجموعات هذا المنفذ؛ تُعرض أي فجوة تغطية دون إلغاء الراحة. ملف CSV يحفظ أيام العمل والراحة ويُبقي النمط والتاريخ الحاليين.", "The reference date starts Team A’s work block; Teams B and C are offset by one-third and two-thirds of the cycle. Rotation changes shifts after rest: day → evening → night. Settings are defaults for this port’s groups; individual groups can override the pattern; coverage gaps are reported without cancelling rest. CSV updates work/rest days and preserves the current saved pattern and reference date.")}</p>
    {changed && !csvFile && <p role="status">{t("احفظ نمط العمل قبل توليد الجدول؛ التوليد يستخدم النمط المحفوظ.", "Save your work pattern before generating; generation uses the saved pattern.")}</p>}
    <p>{t("تُحسب الراحة الدورية والمتاح والفائض يوميًا. الإجازات الإضافية غير مدرجة في هذا الجدول.", "Scheduled rest, available staff and surplus are calculated per day. Additional leave is not included in this roster.")}</p>
    {error && <p className="qmo-error" role="alert">{error}</p>}{message && <p role="status">{message}</p>}
  </section>;
}
