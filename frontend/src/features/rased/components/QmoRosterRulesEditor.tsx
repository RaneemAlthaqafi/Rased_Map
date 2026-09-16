"use client";

import { useCallback, useEffect, useState } from "react";
import {
  createQmoRosterRule,
  deleteQmoRosterRule,
  fetchQmoPortEmployeeRoles,
  fetchQmoRosterPortSettings,
  fetchQmoRosterRules,
  fetchQmoRosterSurplusSuggestion,
  updateQmoRosterPortSettings,
  updateQmoRosterRule,
  type QmoRosterPortSettings,
  type QmoRosterRuleRow,
  type QmoRosterSurplusSuggestion,
} from "@/lib/api/rased-api";

type Lang = "ar" | "en";

interface Props {
  portName: string;
  lang: Lang;
  canEdit: boolean;
}

const LABELS = {
  ar: {
    heading: "قواعد جدول المناوبات",
    subheading: "الحد الأدنى للموظفين لكل مناوبة، حسب نوع المسار والعائلة الوظيفية. تُستخدم هذه القيم لتوليد جدول المناوبات تلقائيًا.",
    cycleHeading: "نمط العمل لهذا المنفذ",
    workDays: "أيام العمل المتتالية",
    restDays: "أيام الراحة المتتالية",
    saveCycle: "حفظ نمط العمل",
    laneType: "نوع المسار",
    jobFamily: "العائلة الوظيفية",
    jobFamilyNoRoles: "ارفع ملف سعة المنفذ أولًا لتحديد الأدوار الوظيفية",
    shift1: "الوردية الأولى",
    shift2: "الوردية الثانية",
    shift3: "الوردية الثالثة",
    totalEmployees: "إجمالي الموظفين",
    onLeave: "المجازون",
    withoutLeave: "بدون المجازين",
    surplus: "الفائض عن الحد الأدنى",
    productivity: "الإنتاجية/ساعة",
    productivityHint: "عدد المركبات في الساعة التي يتوقع أن يتعامل معها موظف واحد",
    peakShift: "المناوبة الأكثر ذروة",
    notes: "ملاحظات",
    save: "حفظ",
    delete: "حذف",
    addRule: "إضافة قاعدة",
    cargo: "شاحنات",
    passenger: "مسافرون",
    empty: "لا توجد قواعد لهذا المنفذ بعد.",
    savedCycle: "تم حفظ نمط العمل.",
    savedRule: "تم الحفظ.",
    jobFamilyRequired: "يرجى إدخال العائلة الوظيفية أولًا.",
    peakShiftAuto: "تُحدَّد تلقائيًا",
    suggest: "اقتراح",
    apply: "تطبيق",
    needsReview: "يحتاج مراجعة بشرية",
  },
  en: {
    heading: "Shift Roster Rules",
    subheading: "Minimum staffing per shift, by lane type and job family. Used to auto-generate the shift roster.",
    cycleHeading: "Work pattern for this port",
    workDays: "Consecutive work days",
    restDays: "Consecutive rest days",
    saveCycle: "Save work pattern",
    laneType: "Lane type",
    jobFamily: "Job family",
    jobFamilyNoRoles: "Upload the port capacity file first to set job roles",
    shift1: "Shift 1",
    shift2: "Shift 2",
    shift3: "Shift 3",
    totalEmployees: "Total employees",
    onLeave: "On leave",
    withoutLeave: "Without leave",
    surplus: "Surplus over minimum",
    productivity: "Productivity/hr",
    productivityHint: "Vehicles/hour one employee is expected to handle",
    peakShift: "Peak shift",
    notes: "Notes",
    save: "Save",
    delete: "Delete",
    addRule: "Add rule",
    cargo: "Cargo",
    passenger: "Passenger",
    empty: "No rules for this port yet.",
    savedCycle: "Work pattern saved.",
    savedRule: "Saved.",
    jobFamilyRequired: "Enter a job family first.",
    peakShiftAuto: "Auto-determined",
    suggest: "Suggest",
    apply: "Apply",
    needsReview: "Needs human review",
  },
} as const;

const LANE_TYPE_LABEL: Record<string, { ar: string; en: string }> = {
  Cargo: { ar: "شاحنات", en: "Cargo" },
  Passenger: { ar: "مسافرون", en: "Passenger" },
};

function emptyDraft() {
  return {
    lane_type: "Cargo",
    job_family: "",
    shift_1_min: 0,
    shift_2_min: 0,
    shift_3_min: 0,
    surplus_count: 0,
    productivity_per_hour: "" as number | "",
  };
}

export function QmoRosterRulesEditor({ portName, lang, canEdit }: Props) {
  const L = LABELS[lang];
  const [rules, setRules] = useState<QmoRosterRuleRow[]>([]);
  const [settings, setSettings] = useState<QmoRosterPortSettings | null>(null);
  const [cycleDraft, setCycleDraft] = useState({ workDays: 12, restDays: 6 });
  const [draft, setDraft] = useState(emptyDraft());
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [suggestions, setSuggestions] = useState<Record<number, QmoRosterSurplusSuggestion>>({});
  const [suggestBusy, setSuggestBusy] = useState<Record<number, boolean>>({});
  const [employeeRoles, setEmployeeRoles] = useState<string[]>([]);

  const load = useCallback(async () => {
    if (!portName) return;
    try {
      const [ruleRows, portSettings, roles] = await Promise.all([
        fetchQmoRosterRules({ port_name: portName }),
        fetchQmoRosterPortSettings(portName),
        fetchQmoPortEmployeeRoles(portName),
      ]);
      setRules(ruleRows);
      setSettings(portSettings);
      setCycleDraft({ workDays: portSettings.workDays, restDays: portSettings.restDays });
      setEmployeeRoles(roles);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, [portName]);

  useEffect(() => {
    setRules([]);
    setSettings(null);
    setError(null);
    setEmployeeRoles([]);
    void load();
  }, [load]);

  async function saveCycle() {
    if (!portName) return;
    setBusy(true);
    setError(null);
    try {
      const saved = await updateQmoRosterPortSettings(portName, {
        work_days: cycleDraft.workDays,
        rest_days: cycleDraft.restDays,
      });
      setSettings(saved);
      setMessage(L.savedCycle);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function saveRuleField(row: QmoRosterRuleRow, patch: Partial<QmoRosterRuleRow>) {
    setRules((prev) => prev.map((r) => (r.id === row.id ? { ...r, ...patch } : r)));
  }

  async function persistRule(row: QmoRosterRuleRow) {
    setBusy(true);
    setError(null);
    try {
      await updateQmoRosterRule(row.id, {
        shift_1_min: row.shift1Min,
        shift_2_min: row.shift2Min,
        shift_3_min: row.shift3Min,
        total_employees: row.totalEmployees,
        on_leave_min: row.onLeaveMin,
        on_leave_max: row.onLeaveMax,
        without_leave_count: row.withoutLeaveCount,
        surplus_count: row.surplusCount,
        productivity_per_hour: row.productivityPerHour,
        notes: row.notes,
      });
      setMessage(L.savedRule);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function suggestSurplus(row: QmoRosterRuleRow) {
    setSuggestBusy((prev) => ({ ...prev, [row.id]: true }));
    setError(null);
    try {
      const suggestion = await fetchQmoRosterSurplusSuggestion(row.id);
      setSuggestions((prev) => ({ ...prev, [row.id]: suggestion }));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSuggestBusy((prev) => ({ ...prev, [row.id]: false }));
    }
  }

  function applySuggestion(row: QmoRosterRuleRow) {
    const suggestion = suggestions[row.id];
    if (!suggestion) return;
    saveRuleField(row, { surplusCount: suggestion.suggestedSurplus });
  }

  async function removeRule(row: QmoRosterRuleRow) {
    setBusy(true);
    setError(null);
    try {
      await deleteQmoRosterRule(row.id);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function addRule() {
    if (!portName) return;
    if (!draft.job_family.trim()) {
      setError(L.jobFamilyRequired);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await createQmoRosterRule({
        port_name: portName,
        lane_type: draft.lane_type,
        job_family: draft.job_family.trim(),
        shift_1_min: draft.shift_1_min,
        shift_2_min: draft.shift_2_min,
        shift_3_min: draft.shift_3_min,
        surplus_count: draft.surplus_count,
        productivity_per_hour: draft.productivity_per_hour === "" ? null : draft.productivity_per_hour,
      });
      setDraft(emptyDraft());
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  if (!portName) return null;

  return (
    <section className="qmo-capacity-settings">
      <div className="qmo-section-heading">
        <div>
          <h2>{L.heading}</h2>
          <p>{L.subheading}</p>
        </div>
      </div>

      <div className="qmo-roster-cycle" style={{ display: "flex", gap: 12, alignItems: "flex-end", flexWrap: "wrap", margin: "8px 0 16px" }}>
        <strong style={{ flexBasis: "100%" }}>{L.cycleHeading}</strong>
        <label>
          {L.workDays}
          <input
            type="number"
            min={1}
            value={cycleDraft.workDays}
            disabled={!canEdit || busy}
            onChange={(e) => setCycleDraft((c) => ({ ...c, workDays: Math.max(1, Number(e.target.value) || 1) }))}
          />
        </label>
        <label>
          {L.restDays}
          <input
            type="number"
            min={1}
            value={cycleDraft.restDays}
            disabled={!canEdit || busy}
            onChange={(e) => setCycleDraft((c) => ({ ...c, restDays: Math.max(1, Number(e.target.value) || 1) }))}
          />
        </label>
        <button type="button" disabled={!canEdit || busy} onClick={saveCycle}>{L.saveCycle}</button>
        {settings && (
          <span>
            {lang === "ar"
              ? `الحالي: ${settings.workDays}/${settings.restDays}`
              : `Current: ${settings.workDays}/${settings.restDays}`}
          </span>
        )}
      </div>

      {error && <p className="qmo-error">{error}</p>}
      {message && !error && <p>{message}</p>}

      <div className="qmo-table-wrap qmo-capacity-table-wrap">
        <table className="qmo-table qmo-capacity-table">
          <thead>
            <tr>
              <th>{L.laneType}</th>
              <th>{L.jobFamily}</th>
              <th>{L.shift1}</th>
              <th>{L.shift2}</th>
              <th>{L.shift3}</th>
              <th>{L.surplus}</th>
              <th title={L.productivityHint}>{L.productivity}</th>
              <th>{L.peakShift}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {rules.map((row) => (
              <tr key={row.id}>
                <td>{LANE_TYPE_LABEL[row.laneType]?.[lang] ?? row.laneType}</td>
                <td>{row.jobFamily}</td>
                <td>
                  <input
                    type="number"
                    min={0}
                    value={row.shift1Min}
                    disabled={!canEdit}
                    onChange={(e) => saveRuleField(row, { shift1Min: Number(e.target.value) || 0 })}
                  />
                </td>
                <td>
                  <input
                    type="number"
                    min={0}
                    value={row.shift2Min}
                    disabled={!canEdit}
                    onChange={(e) => saveRuleField(row, { shift2Min: Number(e.target.value) || 0 })}
                  />
                </td>
                <td>
                  <input
                    type="number"
                    min={0}
                    value={row.shift3Min}
                    disabled={!canEdit}
                    onChange={(e) => saveRuleField(row, { shift3Min: Number(e.target.value) || 0 })}
                  />
                </td>
                <td style={{ whiteSpace: "normal" }}>
                  <div style={{ display: "flex", gap: 4, alignItems: "center" }}>
                    <input
                      type="number"
                      min={0}
                      value={row.surplusCount}
                      disabled={!canEdit}
                      onChange={(e) => saveRuleField(row, { surplusCount: Number(e.target.value) || 0 })}
                    />
                    {canEdit && (
                      <button
                        type="button"
                        disabled={suggestBusy[row.id]}
                        onClick={() => suggestSurplus(row)}
                        title={L.productivityHint}
                      >
                        {L.suggest}
                      </button>
                    )}
                  </div>
                  {suggestions[row.id] && (
                    <div
                      style={{
                        fontSize: 12,
                        marginTop: 4,
                        color: suggestions[row.id].needsHumanReview ? "#c77b1f" : "#6b8a8d",
                        maxWidth: 220,
                        whiteSpace: "normal",
                        wordBreak: "break-word",
                      }}
                    >
                      {/* Reasoning is always plain English from the backend
                          (roster.suggest_surplus), regardless of page
                          language -- force LTR so Arabic bidi reordering
                          doesn't scramble it inside an RTL page. */}
                      <div dir="ltr" style={{ textAlign: "start" }}>{suggestions[row.id].reasoning}</div>
                      {suggestions[row.id].needsHumanReview && <strong>{L.needsReview}</strong>}
                      {canEdit && (
                        <button type="button" onClick={() => applySuggestion(row)}>
                          {L.apply} ({suggestions[row.id].suggestedSurplus})
                        </button>
                      )}
                    </div>
                  )}
                </td>
                <td>
                  <input
                    type="number"
                    min={0}
                    step="0.1"
                    value={row.productivityPerHour ?? ""}
                    disabled={!canEdit}
                    placeholder={L.productivityHint}
                    onChange={(e) =>
                      saveRuleField(row, {
                        productivityPerHour: e.target.value === "" ? null : Number(e.target.value),
                      })
                    }
                  />
                </td>
                <td>{{ 1: L.shift1, 2: L.shift2, 3: L.shift3 }[row.peakShift]}</td>
                <td style={{ display: "flex", gap: 6 }}>
                  <button type="button" disabled={!canEdit || busy} onClick={() => persistRule(row)}>{L.save}</button>
                  <button type="button" disabled={!canEdit || busy} onClick={() => removeRule(row)}>{L.delete}</button>
                </td>
              </tr>
            ))}
            {rules.length === 0 && (
              <tr>
                <td colSpan={9} className="qmo-empty-cell">{L.empty}</td>
              </tr>
            )}
            {canEdit && (
              <tr>
                <td>
                  <select value={draft.lane_type} onChange={(e) => setDraft((d) => ({ ...d, lane_type: e.target.value }))}>
                    <option value="Cargo">{L.cargo}</option>
                    <option value="Passenger">{L.passenger}</option>
                  </select>
                </td>
                <td>
                  {employeeRoles.length > 0 ? (
                    <select
                      value={draft.job_family}
                      onChange={(e) => setDraft((d) => ({ ...d, job_family: e.target.value }))}
                    >
                      <option value="">{L.jobFamily}</option>
                      {employeeRoles.map((role) => (
                        <option key={role} value={role}>{role}</option>
                      ))}
                    </select>
                  ) : (
                    <input
                      value={draft.job_family}
                      placeholder={L.jobFamilyNoRoles}
                      onChange={(e) => setDraft((d) => ({ ...d, job_family: e.target.value }))}
                    />
                  )}
                </td>
                <td>
                  <input
                    type="number"
                    min={0}
                    value={draft.shift_1_min}
                    onChange={(e) => setDraft((d) => ({ ...d, shift_1_min: Number(e.target.value) || 0 }))}
                  />
                </td>
                <td>
                  <input
                    type="number"
                    min={0}
                    value={draft.shift_2_min}
                    onChange={(e) => setDraft((d) => ({ ...d, shift_2_min: Number(e.target.value) || 0 }))}
                  />
                </td>
                <td>
                  <input
                    type="number"
                    min={0}
                    value={draft.shift_3_min}
                    onChange={(e) => setDraft((d) => ({ ...d, shift_3_min: Number(e.target.value) || 0 }))}
                  />
                </td>
                <td>
                  <input
                    type="number"
                    min={0}
                    value={draft.surplus_count}
                    onChange={(e) => setDraft((d) => ({ ...d, surplus_count: Number(e.target.value) || 0 }))}
                  />
                </td>
                <td>
                  <input
                    type="number"
                    min={0}
                    step="0.1"
                    value={draft.productivity_per_hour}
                    placeholder={L.productivityHint}
                    onChange={(e) =>
                      setDraft((d) => ({
                        ...d,
                        productivity_per_hour: e.target.value === "" ? "" : Number(e.target.value),
                      }))
                    }
                  />
                </td>
                <td style={{ color: "#9ebbbf", fontStyle: "italic" }}>{L.peakShiftAuto}</td>
                <td>
                  <button type="button" disabled={busy} onClick={addRule}>{L.addRule}</button>
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
