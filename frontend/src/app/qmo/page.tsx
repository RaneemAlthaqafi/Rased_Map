"use client";

import "./qmo.css";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { RasedAuthGate } from "@/lib/auth/RasedAuthGate";
import { getRasedAuthUser } from "@/lib/auth/rased-auth";
import { useI18n } from "@/lib/i18n/context";
import {
  calculateQmoScenario,
  createQmoScenario,
  fetchQmoDailyMetrics,
  fetchQmoEmployees,
  fetchQmoLanes,
  fetchQmoPortConfig,
  fetchQmoScenarios,
  fetchQmoShifts,
  syncQmoRasedVolume,
  uploadQmoData,
  updateQmoPortConfig,
  updateQmoEmployee,
  type QmoDailyMetricResult,
  type QmoEmployeeRow,
  type QmoLaneResult,
  type QmoPortConfigRow,
  type QmoRunResult,
  type QmoScenario,
  type QmoShiftResult,
} from "@/lib/api/rased-api";

type BusyAction =
  | "loading"
  | "scenario"
  | "sync"
  | "save-config"
  | "save-employee"
  | "calculate"
  | "preview"
  | "upload"
  | "calculate-all"
  | null;

type PreviewTab = "lanes" | "daily" | "shifts";

function toNumber(value: string, fallback: number) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.max(0, n) : fallback;
}

function scenarioLabel(scenario: QmoScenario, lang: "ar" | "en") {
  return scenario.is_baseline
    ? (lang === "ar" ? `الإعداد الأساسي #${scenario.id}` : `Baseline #${scenario.id}`)
    : (lang === "ar" ? `السيناريو #${scenario.id}` : `Scenario #${scenario.id}`);
}

function QmoWorkspace() {
  const { lang, setLang } = useI18n();
  const searchParams = useSearchParams();
  const user = useMemo(() => getRasedAuthUser(), []);
  const isAdmin = user?.role === "admin";
  const adminRequested = searchParams.get("mode") === "admin";
  const adminMode = isAdmin;
  const [scenarios, setScenarios] = useState<QmoScenario[]>([]);
  const [scenarioId, setScenarioId] = useState<number | null>(null);
  const [allConfig, setAllConfig] = useState<QmoPortConfigRow[]>([]);
  const [configRows, setConfigRows] = useState<QmoPortConfigRow[]>([]);
  const [employees, setEmployees] = useState<QmoEmployeeRow[]>([]);
  const [selectedPort, setSelectedPort] = useState("");
  const [dateFilter, setDateFilter] = useState("");
  const [hourFilter, setHourFilter] = useState("");
  const [busy, setBusy] = useState<BusyAction>("loading");
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [runResult, setRunResult] = useState<QmoRunResult | null>(null);
  const [tab, setTab] = useState<PreviewTab>("lanes");
  const [lanes, setLanes] = useState<QmoLaneResult[]>([]);
  const [dailyMetrics, setDailyMetrics] = useState<QmoDailyMetricResult[]>([]);
  const [shifts, setShifts] = useState<QmoShiftResult[]>([]);
  const [employeeFile, setEmployeeFile] = useState<File | null>(null);
  const [volumeFile, setVolumeFile] = useState<File | null>(null);

  const t = useCallback((ar: string, en: string) => lang === "ar" ? ar : en, [lang]);

  const selectedScenario = useMemo(
    () => scenarios.find((s) => s.id === scenarioId) ?? null,
    [scenarioId, scenarios],
  );
  const canEditPortConfig = adminMode && !!selectedScenario?.is_baseline;
  const canEditEmployees = !!selectedScenario && (adminMode ? selectedScenario.is_baseline : !selectedScenario.is_baseline);
  const ports = useMemo(
    () => Array.from(new Set(allConfig.map((row) => row.portName))).sort(),
    [allConfig],
  );

  const loadScenarios = useCallback(async () => {
    setBusy("loading");
    setError(null);
    try {
      const rows = await fetchQmoScenarios();
      const visible = rows.filter((scenario) => adminMode ? scenario.is_baseline : !scenario.is_baseline);
      setScenarios(visible);
      setScenarioId((current) => visible.some((scenario) => scenario.id === current) ? current : visible[0]?.id ?? null);
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(null);
    }
  }, [adminMode]);

  const loadScenarioConfig = useCallback(async (id: number) => {
    setBusy("loading");
    setError(null);
    try {
      const rows = await fetchQmoPortConfig(id);
      setAllConfig(rows);
      const nextPort = selectedPort && rows.some((row) => row.portName === selectedPort)
        ? selectedPort
        : rows[0]?.portName ?? "";
      setSelectedPort(nextPort);
    } catch (e) {
      setError(String(e));
      setAllConfig([]);
    } finally {
      setBusy(null);
    }
  }, [selectedPort]);

  const loadPortRows = useCallback(async (id: number, portName: string) => {
    if (!portName) {
      setConfigRows([]);
      setEmployees([]);
      return;
    }
    setBusy("loading");
    setError(null);
    try {
      const [config, employeeRows] = await Promise.all([
        fetchQmoPortConfig(id, { port_name: portName }),
        fetchQmoEmployees(id, { port_name: portName }),
      ]);
      setConfigRows(config);
      setEmployees(employeeRows);
    } catch (e) {
      setError(String(e));
      setConfigRows([]);
      setEmployees([]);
    } finally {
      setBusy(null);
    }
  }, []);

  useEffect(() => {
    loadScenarios();
  }, [loadScenarios]);

  useEffect(() => {
    if (scenarioId != null) {
      loadScenarioConfig(scenarioId);
    }
  }, [scenarioId, loadScenarioConfig]);

  useEffect(() => {
    if (scenarioId != null) {
      loadPortRows(scenarioId, selectedPort);
    }
  }, [scenarioId, selectedPort, loadPortRows]);

  const createScenario = async () => {
    setBusy("scenario");
    setError(null);
    setMessage(null);
    try {
      const scenario = await createQmoScenario();
      const rows = await fetchQmoScenarios();
      setScenarios(rows.filter((row) => !row.is_baseline));
      setScenarioId(scenario.id);
      setMessage(t(`تم إنشاء السيناريو #${scenario.id}`, `Scenario #${scenario.id} created`));
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(null);
    }
  };

  const syncVolume = async () => {
    setBusy("sync");
    setError(null);
    setMessage(null);
    try {
      await syncQmoRasedVolume();
      setRunResult(null);
      setLanes([]);
      setDailyMetrics([]);
      setShifts([]);
      setMessage(t("تمت مزامنة توقعات راصد مع مدخلات QMO", "Rased volume synced into QMO inputs"));
      await loadScenarios();
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(null);
    }
  };

  const saveEmployeeRow = async (row: QmoEmployeeRow) => {
    if (!scenarioId || !canEditEmployees) return;
    setBusy("save-employee");
    setError(null);
    setMessage(null);
    try {
      await updateQmoEmployee(scenarioId, row.id, {
        shift_1: row.shift1,
        shift_2: row.shift2,
        shift_3: row.shift3,
      });
      setRunResult(null);
      setMessage(t("تم حفظ أعداد الموظفين", "Employee shifts saved"));
      await loadPortRows(scenarioId, selectedPort);
      await loadScenarios();
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(null);
    }
  };

  const saveConfigRow = async (row: QmoPortConfigRow) => {
    if (!scenarioId || !canEditPortConfig) return;
    setBusy("save-config");
    setError(null);
    setMessage(null);
    try {
      await updateQmoPortConfig(scenarioId, row.id, {
        stage_pct: row.stagePct,
        num_lanes: row.numLanes,
        process_time_sec: row.processTimeSec,
        max_wait_min: row.maxWaitMin,
        lanes_per_employee: row.lanesPerEmployee,
        employee_role: row.employeeRole,
      });
      setRunResult(null);
      setMessage(t("تم حفظ إعدادات المنفذ الأساسية", "Baseline port configuration saved"));
      await loadPortRows(scenarioId, selectedPort);
      await loadScenarios();
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(null);
    }
  };

  const calculate = async () => {
    if (!scenarioId || !selectedPort) return;
    setBusy("calculate");
    setError(null);
    setMessage(null);
    try {
      const result = await calculateQmoScenario(scenarioId, { port_name: selectedPort });
      setRunResult(result);
      setMessage(t("تم الحساب وحفظ النتائج", "Calculation saved"));
      await loadScenarios();
      await loadPreview(tab);
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(null);
    }
  };

  const uploadInputs = async () => {
    if (!employeeFile && !volumeFile) return;
    setBusy("upload");
    setError(null);
    setMessage(null);
    try {
      const result = await uploadQmoData({
        employee_file: employeeFile ?? undefined,
        volume_file: volumeFile ?? undefined,
      });
      setScenarioId(result.baseline_id);
      setRunResult(null);
      setMessage(
        `Baseline updated: ${result.port_config_rows ?? 0} config, ${result.employee_rows ?? 0} employee, ${result.volume_rows ?? 0} volume rows imported`,
      );
      await loadScenarios();
      await loadScenarioConfig(result.baseline_id);
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(null);
    }
  };

  const calculateAll = async () => {
    if (!scenarioId) return;
    setBusy("calculate-all");
    setError(null);
    setMessage(null);
    try {
      const result = await calculateQmoScenario(scenarioId);
      setRunResult(result);
      setMessage(`All ports calculated and saved (${result.lanes_rows} lane rows across ${result.dates_processed} dates)`);
      await loadScenarios();
      if (selectedPort) await loadPreview(tab);
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(null);
    }
  };

  const loadPreview = async (nextTab: PreviewTab = tab) => {
    if (!scenarioId || !selectedPort) return;
    setBusy("preview");
    setError(null);
    const hour = hourFilter === "" ? undefined : toNumber(hourFilter, 0);
    const shared = { date: dateFilter || undefined, hour, limit: 100 };
    try {
      if (nextTab === "lanes") {
        const rows = await fetchQmoLanes(scenarioId, selectedPort, shared);
        setLanes(rows);
      } else if (nextTab === "daily") {
        const rows = await fetchQmoDailyMetrics(scenarioId, selectedPort);
        setDailyMetrics(rows);
      } else {
        const rows = await fetchQmoShifts(scenarioId, selectedPort, { date: dateFilter || undefined });
        setShifts(rows);
      }
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(null);
    }
  };

  const updateConfigLocal = (id: number, patch: Partial<QmoPortConfigRow>) => {
    setConfigRows((rows) => rows.map((row) => (row.id === id ? { ...row, ...patch } : row)));
  };

  const updateEmployeeLocal = (id: number, patch: Partial<QmoEmployeeRow>) => {
    setEmployees((rows) => rows.map((row) => (row.id === id ? { ...row, ...patch } : row)));
  };

  const setPreviewTab = (nextTab: PreviewTab) => {
    setTab(nextTab);
    loadPreview(nextTab);
  };

  if (adminRequested && !isAdmin) {
    return (
      <main className="qmo-page">
        <section className="qmo-access-denied" role="alert">
          <h1>{t("هذه الصفحة مخصصة للمشرفين", "Administrator access required")}</h1>
          <p>{t("لا يمنح رابط الصفحة صلاحيات إدارية. استخدم حسابًا مخولًا.", "The URL does not grant administrative permissions. Use an authorized account.")}</p>
          <Link href="/qmo">{t("العودة إلى سيناريوهات المنفذ", "Back to port scenarios")}</Link>
        </section>
      </main>
    );
  }

  return (
    <main className="qmo-page" dir={lang === "ar" ? "rtl" : "ltr"}>
      <header className="qmo-header">
        <div>
          <p className="qmo-kicker">{adminMode ? t("إدارة QMO", "QMO Admin") : t("سيناريو QMO", "QMO Manager")}</p>
          <h1>{adminMode ? t("الإعدادات الأساسية والحساب", "Baseline configuration and calculation") : t("تخطيط الموارد حسب توقع الحركة", "Staffing scenarios from forecast demand")}</h1>
        </div>
        <nav className="qmo-nav">
          <Link href="/rased">{t("راصد", "Rased")}</Link>
          <div className="qmo-language" aria-label={t("اللغة", "Language")}>
            <button type="button" className={lang === "ar" ? "is-active" : ""} onClick={() => setLang("ar")}>العربية</button>
            <button type="button" className={lang === "en" ? "is-active" : ""} onClick={() => setLang("en")}>English</button>
          </div>
        </nav>
      </header>

      {adminMode && <section className="qmo-panel qmo-upload-panel" aria-label="QMO data upload">
        <div className="qmo-section-head">
          <div>
            <p className="qmo-kicker">Admin inputs</p>
            <h2>{t("رفع بيانات الموظفين والحركة", "Upload employee and volume data")}</h2>
          </div>
          <span>{t("ملفات CSV", "CSV files")}</span>
        </div>
        <div className="qmo-upload-grid">
          <label><span>{t("مناوبات الموظفين", "Employee shifts")}</span><input type="file" accept=".csv,text/csv" onChange={(e) => setEmployeeFile(e.target.files?.[0] ?? null)} /></label>
          <label><span>{t("الحركة بالساعة", "Hourly volume")}</span><input type="file" accept=".csv,text/csv" onChange={(e) => setVolumeFile(e.target.files?.[0] ?? null)} /></label>
          <button type="button" className="qmo-primary" onClick={uploadInputs} disabled={busy !== null || (!employeeFile && !volumeFile)}>
            {t("رفع إلى الإعداد الأساسي", "Upload to baseline")}
          </button>
        </div>
        <p className="qmo-upload-help">Uploading a file replaces that baseline dataset. Files left empty remain unchanged.</p>
      </section>}

      <section className="qmo-toolbar" aria-label="Scenario controls">
        <label>
          <span>{t("السيناريو", "Scenario")}</span>
          <select
            value={scenarioId ?? ""}
            onChange={(e) => setScenarioId(Number(e.target.value))}
            disabled={busy === "loading"}
          >
            {scenarios.map((scenario) => (
              <option key={scenario.id} value={scenario.id}>
                {scenarioLabel(scenario, lang)} {scenario.has_results ? t("· محسوب", "· saved") : t("· غير محسوب", "· empty")}
              </option>
            ))}
          </select>
        </label>

        <label>
          <span>{t("المنفذ", "Port")}</span>
          <select value={selectedPort} onChange={(e) => setSelectedPort(e.target.value)}>
            {ports.map((port) => (
              <option key={port} value={port}>{port}</option>
            ))}
          </select>
        </label>

        {!adminMode && <button type="button" onClick={createScenario} disabled={busy !== null}>
          {t("سيناريو جديد", "New scenario")}
        </button>}
        {adminMode && <button type="button" onClick={syncVolume} disabled={busy !== null}>
          {t("مزامنة توقعات راصد", "Sync Rased volume")}
        </button>}
        <button type="button" className="qmo-primary" onClick={calculate} disabled={!scenarioId || !selectedPort || busy !== null}>
          {t("حساب المنفذ", "Run selected port")}
        </button>
        {adminMode && <button type="button" className="qmo-primary" onClick={calculateAll} disabled={!scenarioId || busy !== null}>
          {t("حساب جميع المنافذ", "Run all ports")}
        </button>}
      </section>

      {busy === "loading" && scenarios.length === 0 && (
        <section className="qmo-state" aria-live="polite">
          <span className="qmo-state-spinner" aria-hidden />
          {t("جارٍ تحميل بيانات QMO...", "Loading QMO data...")}
        </section>
      )}

      {busy !== "loading" && scenarios.length === 0 && !error && (
        <section className="qmo-state">
          <h2>{t("لا يوجد سيناريو محفوظ", "No saved scenario")}</h2>
          <p>{adminMode ? t("تحقق من قاعدة QMO الأساسية.", "Check the QMO baseline database.") : t("أنشئ سيناريو لبدء تخطيط موارد منفذك.", "Create a scenario to start planning resources for your port.")}</p>
        </section>
      )}

      {(message || error || adminMode) && (
        <section className={`qmo-alert ${error ? "is-error" : selectedScenario?.is_baseline ? "is-warn" : "is-ok"}`}>
          {error ?? message ?? "Admin baseline changes become defaults copied into new manager scenarios."}
        </section>
      )}

      <section className="qmo-grid">
        <div className="qmo-panel">
          <div className="qmo-section-head">
            <div>
              <p className="qmo-kicker">{t("الطاقة التشغيلية", "Capacity config")}</p>
              <h2>{t("مراحل المعالجة والمسارات", "Port stages and lanes")}</h2>
            </div>
            <span>{configRows.length} rows · {canEditPortConfig ? "admin editable" : "read only"}</span>
          </div>
          <div className="qmo-table-wrap">
            <table className="qmo-table">
              <thead>
                <tr>
                  <th>{t("المسار", "Track")}</th>
                  <th>{t("المرحلة", "Stage")}</th>
                  <th>{t("نسبة المرحلة", "Stage %")}</th>
                  <th>{t("المسارات", "Lanes")}</th>
                  <th>{t("زمن المعالجة", "Process sec")}</th>
                  <th>{t("أقصى انتظار", "Max wait")}</th>
                  <th>{t("مسار/موظف", "Lanes / emp")}</th>
                  <th>{t("الدور", "Role")}</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {configRows.map((row) => (
                  <tr key={row.id}>
                    <td>{row.laneType} / {row.direction} / {row.typeTrack}</td>
                    <td>{row.stage}</td>
                    <td>
                      <input
                        type="number"
                        value={row.stagePct}
                        disabled={!canEditPortConfig}
                        onChange={(e) => updateConfigLocal(row.id, { stagePct: toNumber(e.target.value, row.stagePct) })}
                      />
                    </td>
                    <td>
                      <input
                        type="number"
                        value={row.numLanes}
                        disabled={!canEditPortConfig}
                        onChange={(e) => updateConfigLocal(row.id, { numLanes: toNumber(e.target.value, row.numLanes) })}
                      />
                    </td>
                    <td>
                      <input
                        type="number"
                        value={row.processTimeSec}
                        disabled={!canEditPortConfig}
                        onChange={(e) => updateConfigLocal(row.id, { processTimeSec: toNumber(e.target.value, row.processTimeSec) })}
                      />
                    </td>
                    <td>
                      <input
                        type="number"
                        value={row.maxWaitMin}
                        disabled={!canEditPortConfig}
                        onChange={(e) => updateConfigLocal(row.id, { maxWaitMin: toNumber(e.target.value, row.maxWaitMin) })}
                      />
                    </td>
                    <td>
                      <input
                        type="number"
                        value={row.lanesPerEmployee}
                        disabled={!canEditPortConfig}
                        onChange={(e) => updateConfigLocal(row.id, { lanesPerEmployee: toNumber(e.target.value, row.lanesPerEmployee) })}
                      />
                    </td>
                    <td>
                      <input
                        value={row.employeeRole ?? ""}
                        disabled={!canEditPortConfig}
                        onChange={(e) => updateConfigLocal(row.id, { employeeRole: e.target.value || null })}
                      />
                    </td>
                    <td>{canEditPortConfig ? <button type="button" disabled={busy !== null} onClick={() => saveConfigRow(row)}>{t("حفظ", "Save")}</button> : <span aria-label="Read only">{t("للقراءة", "Locked")}</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="qmo-panel">
          <div className="qmo-section-head">
            <div>
              <p className="qmo-kicker">{t("الموارد", "Staffing")}</p>
              <h2>{t("الموظفون حسب المناوبة", "Employee shifts")}</h2>
            </div>
            <span>{employees.length} roles</span>
          </div>
          <div className="qmo-table-wrap">
            <table className="qmo-table">
              <thead>
                <tr>
                  <th>{t("الدور", "Role")}</th>
                  <th>{t("المناوبة الأولى", "Shift 1")}</th>
                  <th>{t("المناوبة الثانية", "Shift 2")}</th>
                  <th>{t("المناوبة الثالثة", "Shift 3")}</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {employees.map((row) => (
                  <tr key={row.id}>
                    <td>{row.employeeRole}</td>
                    <td>
                      <input
                        type="number"
                        value={row.shift1}
                        disabled={!canEditEmployees}
                        onChange={(e) => updateEmployeeLocal(row.id, { shift1: toNumber(e.target.value, row.shift1) })}
                      />
                    </td>
                    <td>
                      <input
                        type="number"
                        value={row.shift2}
                        disabled={!canEditEmployees}
                        onChange={(e) => updateEmployeeLocal(row.id, { shift2: toNumber(e.target.value, row.shift2) })}
                      />
                    </td>
                    <td>
                      <input
                        type="number"
                        value={row.shift3}
                        disabled={!canEditEmployees}
                        onChange={(e) => updateEmployeeLocal(row.id, { shift3: toNumber(e.target.value, row.shift3) })}
                      />
                    </td>
                    <td>
                      <button type="button" disabled={!canEditEmployees || busy !== null} onClick={() => saveEmployeeRow(row)}>
                        {t("حفظ", "Save")}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <section className="qmo-panel">
        <div className="qmo-section-head">
          <div>
            <p className="qmo-kicker">{t("النتائج المحفوظة", "Saved outputs")}</p>
            <h2>{t("نتائج الحساب", "Calculation results")}</h2>
          </div>
          {runResult && (
            <span>
              {runResult.lanes_rows} lanes / {runResult.daily_metrics_rows} daily / {runResult.shift_summary_rows} shifts
            </span>
          )}
        </div>

        <div className="qmo-preview-controls">
          <div className="qmo-tabs">
            <button type="button" className={tab === "lanes" ? "is-active" : ""} onClick={() => setPreviewTab("lanes")}>{t("المسارات", "Lanes")}</button>
            <button type="button" className={tab === "daily" ? "is-active" : ""} onClick={() => setPreviewTab("daily")}>{t("اليومي", "Daily")}</button>
            <button type="button" className={tab === "shifts" ? "is-active" : ""} onClick={() => setPreviewTab("shifts")}>{t("المناوبات", "Shifts")}</button>
          </div>
          <label>
            <span>{t("التاريخ", "Date")}</span>
            <input value={dateFilter} placeholder="2026-07-05" onChange={(e) => setDateFilter(e.target.value)} />
          </label>
          <label>
            <span>{t("الساعة", "Hour")}</span>
            <input type="number" value={hourFilter} onChange={(e) => setHourFilter(e.target.value)} />
          </label>
          <button type="button" onClick={() => loadPreview()} disabled={busy !== null}>{t("تحديث", "Refresh")}</button>
        </div>

        <div className="qmo-table-wrap">
          {tab === "lanes" && (
            <table className="qmo-table">
              <thead>
                <tr>
                  <th>{t("التاريخ", "Date")}</th>
                  <th>{t("الساعة", "Hour")}</th>
                  <th>{t("المرحلة", "Stage")}</th>
                  <th>{t("الحركة", "Volume")}</th>
                  <th>{t("المسارات", "Lanes")}</th>
                  <th>{t("الموظفون", "Staff")}</th>
                  <th>{t("الحالة", "Status")}</th>
                </tr>
              </thead>
              <tbody>
                {lanes.map((row, index) => (
                  <tr key={`${row.date}-${row.hour}-${row.stage}-${index}`}>
                    <td>{row.date}</td>
                    <td>{row.hour}</td>
                    <td>{row.stage}</td>
                    <td>{row.stageVolume}</td>
                    <td>{row.lanesToOpen}</td>
                    <td>{row.employeesAssigned}</td>
                    <td>{row.status}</td>
                  </tr>
                ))}
                {lanes.length === 0 && <tr><td colSpan={7} className="qmo-empty-cell">{t("لا توجد نتائج. شغّل الحساب أولًا.", "No results. Run the calculation first.")}</td></tr>}
              </tbody>
            </table>
          )}

          {tab === "daily" && (
            <table className="qmo-table">
              <thead>
                <tr>
                  <th>{t("التاريخ", "Date")}</th>
                  <th>{t("المسار", "Track")}</th>
                  <th>{t("الاتجاه", "Direction")}</th>
                  <th>{t("وسيط المعالجة", "Process median")}</th>
                  <th>{t("متوسط المعالجة", "Process mean")}</th>
                  <th>{t("وسيط الانتظار", "Wait median")}</th>
                  <th>{t("متوسط الانتظار", "Wait mean")}</th>
                  <th>{t("نسبة الانتظار", "Wait % mean")}</th>
                </tr>
              </thead>
              <tbody>
                {dailyMetrics.map((row, index) => (
                  <tr key={`${row.date}-${row.laneType}-${row.direction}-${index}`}>
                    <td>{row.date}</td>
                    <td>{row.laneType} / {row.typeTrack}</td>
                    <td>{row.direction}</td>
                    <td>{row.processTimeMedian ?? ""}</td>
                    <td>{row.processTimeMean ?? ""}</td>
                    <td>{row.waitTimeMedian ?? ""}</td>
                    <td>{row.waitTimeMean ?? ""}</td>
                    <td>{row.waitTimePctMean ?? ""}</td>
                  </tr>
                ))}
                {dailyMetrics.length === 0 && <tr><td colSpan={8} className="qmo-empty-cell">{t("لا توجد نتائج يومية محفوظة.", "No saved daily results.")}</td></tr>}
              </tbody>
            </table>
          )}

          {tab === "shifts" && (
            <table className="qmo-table">
              <thead>
                <tr>
                  <th>{t("التاريخ", "Date")}</th>
                  <th>{t("المناوبة", "Shift")}</th>
                  <th>{t("المسار", "Track")}</th>
                  <th>{t("الاتجاه", "Direction")}</th>
                  <th>{t("المسارات", "Lanes")}</th>
                  <th>{t("الموظفون", "Staff")}</th>
                  <th>{t("الاستغلال", "Utilization")}</th>
                  <th>{t("الحالة", "Status")}</th>
                </tr>
              </thead>
              <tbody>
                {shifts.map((row, index) => (
                  <tr key={`${row.date}-${row.shift}-${row.laneType}-${index}`}>
                    <td>{row.date}</td>
                    <td>{row.shift}</td>
                    <td>{row.laneType}</td>
                    <td>{row.direction}</td>
                    <td>{row.lanesOpen ?? ""}</td>
                    <td>{row.employeesAssigned ?? ""}</td>
                    <td>{row.utilizationPct ?? ""}</td>
                    <td>{row.status ?? ""}</td>
                  </tr>
                ))}
                {shifts.length === 0 && <tr><td colSpan={8} className="qmo-empty-cell">{t("لا توجد نتائج للمناوبات محفوظة.", "No saved shift results.")}</td></tr>}
              </tbody>
            </table>
          )}
        </div>
      </section>
    </main>
  );
}

export default function QmoPage() {
  return (
    <RasedAuthGate>
      <Suspense fallback={<main className="qmo-page">Loading QMO...</main>}>
        <QmoWorkspace />
      </Suspense>
    </RasedAuthGate>
  );
}
