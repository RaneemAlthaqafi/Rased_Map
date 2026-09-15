"use client";

import "./qmo.css";
import { QmoForecastDate } from "./QmoForecastDate";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { RasedAuthGate } from "@/lib/auth/RasedAuthGate";
import { QmoRosterRulesEditor } from "@/features/rased/components/QmoRosterRulesEditor";
import { QmoShiftRosterTable } from "@/features/rased/components/QmoShiftRosterTable";
import { getRasedAuthUser } from "@/lib/auth/rased-auth";
import { useI18n } from "@/lib/i18n/context";
import {
  calculateQmoScenario,
  createQmoScenario,
  fetchQmoDailyMetrics,
  fetchQmoEmployees,
  fetchQmoForecastDates,
  fetchQmoLanes,
  fetchQmoPortConfig,
  fetchQmoScenarios,
  fetchQmoShifts,
  syncQmoRasedVolume,
  uploadQmoData,
  updateQmoEmployee,
  updateQmoPortConfig,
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
  | "calculate"
  | "results"
  | "upload"
  | "calculate-all"
  | null;

type DetailTab = "shifts" | "lanes" | "daily";
type Lang = "ar" | "en";

const SHIFT_META = [
  { id: "1", ar: "المناوبة الأولى", en: "Shift 1", time: "07:00–15:00", key: "shift1" as const },
  { id: "2", ar: "المناوبة الثانية", en: "Shift 2", time: "15:00–23:00", key: "shift2" as const },
  { id: "3", ar: "المناوبة الثالثة", en: "Shift 3", time: "23:00–07:00", key: "shift3" as const },
];

const PORT_NAMES_AR: Record<string, string> = {
  "al batha": "البطحاء",
  "al bathaa": "البطحاء",
  "al ruqai": "الرقعي",
  "al raqi": "الرقعي",
  "al raqee": "الرقعي",
  "al khafji": "الخفجي",
  salwa: "سلوى",
  selwa: "سلوى",
  "rub al khali": "الربع الخالي",
  "rubal khali": "الربع الخالي",
  "halat ammar": "حالة عمار",
  "halet ammar": "حالة عمار",
  "al durra": "الدرة",
  "al wadiah": "الوديعة",
  "king fahd causeway": "جسر الملك فهد",
  "jadeedat arar": "جديدة عرعر",
  "jadidat arar": "جديدة عرعر",
  "jadidah arar": "جديدة عرعر",
  "al hadithah": "الحديثة",
  "al haditha": "الحديثة",
};

const ROLE_NAMES_AR: Record<string, string> = {
  inspector: "مفتش",
  registrar: "مسجل",
  "k9 specialist": "مختص تفتيش أمني",
  "xray specialist": "مختص أشعة",
};

const STAGE_NAMES_AR: Record<string, string> = {
  clearance: "فسح",
  "inspection k9": "تفتيش أمني",
  "manual inspection": "تفتيش يدوي",
  registration: "تسجيل",
  sorting: "فرز",
  "x ray": "أشعة",
  xray: "أشعة",
  passport: "جوازات",
  insurance: "تأمين",
};

function normalize(value: string | null | undefined) {
  return (value ?? "")
    .toLowerCase()
    .replace(/[’'_-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function toNumber(value: string, fallback: number) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.max(0, Math.round(number)) : fallback;
}

function portLabel(port: string, lang: Lang) {
  return lang === "ar" ? PORT_NAMES_AR[normalize(port)] ?? port : port;
}

function roleLabel(role: string | null, lang: Lang) {
  if (!role) return lang === "ar" ? "غير محدد" : "Not set";
  return lang === "ar" ? ROLE_NAMES_AR[normalize(role)] ?? role : role;
}

function laneLabel(value: string, lang: Lang) {
  if (lang === "en") return value;
  const key = normalize(value);
  if (key.includes("passenger")) return "مسافرون";
  if (key.includes("cargo") || key.includes("truck")) return "شاحنات";
  return value;
}

function directionLabel(value: string, lang: Lang) {
  if (lang === "en") return value;
  const key = normalize(value);
  if (key.includes("arrival") || key.includes("import")) return "وارد";
  if (key.includes("departure") || key.includes("export")) return "صادر";
  return value;
}

function stageLabel(value: string, lang: Lang) {
  return lang === "ar" ? STAGE_NAMES_AR[normalize(value)] ?? value : value;
}

function statusKey(value: string | null | undefined) {
  const key = normalize(value);
  if (key.includes("critical") || key.includes("severe")) return "critical";
  if (key.includes("warning") || key.includes("attention")) return "warning";
  return "normal";
}

function statusLabel(value: string | null | undefined, lang: Lang) {
  const key = statusKey(value);
  if (lang === "en") return key === "critical" ? "Needs action" : key === "warning" ? "Monitor" : "Ready";
  return key === "critical" ? "يحتاج إجراء" : key === "warning" ? "تحت المتابعة" : "جاهز";
}

function shiftLabel(value: string, lang: Lang) {
  const match = value.match(/(1|2|3)/)?.[1];
  const shift = SHIFT_META.find((item) => item.id === match);
  return shift ? (lang === "ar" ? shift.ar : shift.en) : value;
}

function scenarioLabel(scenario: QmoScenario, lang: Lang) {
  if (scenario.is_baseline) return lang === "ar" ? "الإعداد المعتمد" : "Approved baseline";
  return lang === "ar" ? `خطة محفوظة ${scenario.id}` : `Saved plan ${scenario.id}`;
}

function employeeSignature(rows: QmoEmployeeRow[]) {
  return rows.map((row) => `${row.id}:${row.shift1}:${row.shift2}:${row.shift3}`).join("|");
}

function formatNumber(value: number | null | undefined, lang: Lang, maximumFractionDigits = 0) {
  if (value == null || !Number.isFinite(value)) return "—";
  return new Intl.NumberFormat(lang === "ar" ? "ar-SA" : "en-US", { maximumFractionDigits }).format(value);
}

function errorText(error: unknown, lang: Lang) {
  const detail = error instanceof Error ? error.message : String(error);
  const summary = lang === "ar"
    ? "تعذر إكمال العملية. تحقق من الاتصال ثم أعد المحاولة."
    : "The action could not be completed. Check the connection and try again.";
  return { summary, detail };
}

interface ShiftSummary {
  id: string;
  label: string;
  time: string;
  capacityIssueCount: number;
  bottleneckStage: string | null;
  bottleneckLaneType: string | null;
  bottleneckDirection: string | null;
  bottleneckRequiredLanes: number;
  bottleneckAvailableLanes: number;
  bottleneckLaneGap: number;
  requiredStaff: number;
  availableStaff: number;
  staffGap: number;
  staffIssueCount: number;
  bottleneckRole: string | null;
  bottleneckRequiredStaff: number;
  bottleneckAvailableStaff: number;
  bottleneckStaffGap: number;
  status: "critical" | "warning" | "normal";
}

function buildShiftSummary(rows: QmoShiftResult[], lang: Lang): ShiftSummary[] {
  return SHIFT_META.flatMap((shift) => {
    const matching = rows.filter((row) => row.shift.match(/(1|2|3)/)?.[1] === shift.id);
    const row = matching.find((item) =>
      item.requiredStaff != null
      && item.capacityIssueCount != null
      && item.staffIssueCount != null
    );
    if (!row) return [];
    return [{
      id: shift.id,
      label: lang === "ar" ? shift.ar : shift.en,
      time: shift.time,
      capacityIssueCount: row.capacityIssueCount ?? 0,
      bottleneckStage: row.bottleneckStage ?? null,
      bottleneckLaneType: row.bottleneckLaneType ?? null,
      bottleneckDirection: row.bottleneckDirection ?? null,
      bottleneckRequiredLanes: row.bottleneckRequiredLanes ?? 0,
      bottleneckAvailableLanes: row.bottleneckAvailableLanes ?? 0,
      bottleneckLaneGap: row.bottleneckLaneGap ?? 0,
      requiredStaff: row.requiredStaff ?? 0,
      availableStaff: row.availableStaff ?? 0,
      staffGap: row.staffGap ?? 0,
      staffIssueCount: row.staffIssueCount ?? 0,
      bottleneckRole: row.bottleneckRole ?? null,
      bottleneckRequiredStaff: row.bottleneckRequiredStaff ?? 0,
      bottleneckAvailableStaff: row.bottleneckAvailableStaff ?? 0,
      bottleneckStaffGap: row.bottleneckStaffGap ?? 0,
      status: statusKey(row.status),
    }];
  });
}

function QmoWorkspace() {
  const { lang, setLang } = useI18n();
  const searchParams = useSearchParams();
  const user = useMemo(() => getRasedAuthUser(), []);
  const isAdmin = user?.role === "admin";
  const adminRequested = searchParams.get("mode") === "admin";
  const [scenarios, setScenarios] = useState<QmoScenario[]>([]);
  const [scenarioId, setScenarioId] = useState<number | null>(null);
  const [allConfig, setAllConfig] = useState<QmoPortConfigRow[]>([]);
  const [configRows, setConfigRows] = useState<QmoPortConfigRow[]>([]);
  const [employees, setEmployees] = useState<QmoEmployeeRow[]>([]);
  const [savedEmployeeSignature, setSavedEmployeeSignature] = useState("");
  const [selectedPort, setSelectedPort] = useState("");
  const [selectedDate, setSelectedDate] = useState("");
  const [forecastDates, setForecastDates] = useState<string[]>([]);
  const [busy, setBusy] = useState<BusyAction>("loading");
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<{ summary: string; detail: string } | null>(null);
  const [runResult, setRunResult] = useState<QmoRunResult | null>(null);
  const [detailTab, setDetailTab] = useState<DetailTab>("shifts");
  const [lanes, setLanes] = useState<QmoLaneResult[]>([]);
  const [dailyMetrics, setDailyMetrics] = useState<QmoDailyMetricResult[]>([]);
  const [shifts, setShifts] = useState<QmoShiftResult[]>([]);
  const [employeeFile, setEmployeeFile] = useState<File | null>(null);
  const [volumeFile, setVolumeFile] = useState<File | null>(null);

  const t = useCallback((ar: string, en: string) => lang === "ar" ? ar : en, [lang]);
  const selectedScenario = useMemo(() => scenarios.find((scenario) => scenario.id === scenarioId) ?? null, [scenarioId, scenarios]);
  const canEditPortConfig = isAdmin && Boolean(selectedScenario?.is_baseline);
  const canEditEmployees = Boolean(selectedScenario) && (isAdmin ? Boolean(selectedScenario?.is_baseline) : !selectedScenario?.is_baseline);
  const hasEmployeeChanges = employeeSignature(employees) !== savedEmployeeSignature;
  const ports = useMemo(() => Array.from(new Set(allConfig.map((row) => row.portName))).sort(), [allConfig]);
  // Historical QMO summaries can be aggregate rows without a date. They remain
  // valid for the selected result window and must not disappear behind a date filter.
  const visibleShifts = useMemo(() => shifts.filter((row) => !selectedDate || !row.date || row.date === selectedDate), [selectedDate, shifts]);
  const visibleLanes = useMemo(() => lanes.filter((row) => !selectedDate || row.date === selectedDate), [lanes, selectedDate]);
  const visibleDaily = useMemo(() => dailyMetrics.filter((row) => !selectedDate || row.date === selectedDate), [dailyMetrics, selectedDate]);
  const shiftSummary = useMemo(() => buildShiftSummary(visibleShifts, lang), [lang, visibleShifts]);

  const loadScenarios = useCallback(async () => {
    setBusy("loading");
    setError(null);
    try {
      const rows = await fetchQmoScenarios();
      const visible = rows.filter((scenario) => isAdmin ? scenario.is_baseline : !scenario.is_baseline);
      setScenarios(visible);
      setScenarioId((current) => visible.some((scenario) => scenario.id === current) ? current : visible[0]?.id ?? null);
    } catch (caught) {
      setError(errorText(caught, lang));
    } finally {
      setBusy(null);
    }
  }, [isAdmin, lang]);

  const loadScenarioConfig = useCallback(async (id: number) => {
    setBusy("loading");
    setError(null);
    try {
      const rows = await fetchQmoPortConfig(id);
      setAllConfig(rows);
      setSelectedPort((current) => current && rows.some((row) => row.portName === current) ? current : rows[0]?.portName ?? "");
    } catch (caught) {
      setError(errorText(caught, lang));
      setAllConfig([]);
    } finally {
      setBusy(null);
    }
  }, [lang]);

  const loadPortRows = useCallback(async (id: number, portName: string) => {
    if (!portName) {
      setConfigRows([]);
      setEmployees([]);
      setSavedEmployeeSignature("");
      setForecastDates([]);
      return;
    }
    setBusy("loading");
    setError(null);
    try {
      const [config, employeeRows, dates] = await Promise.all([
        fetchQmoPortConfig(id, { port_name: portName }),
        fetchQmoEmployees(id, { port_name: portName }),
        fetchQmoForecastDates(id, portName),
      ]);
      setConfigRows(config);
      setEmployees(employeeRows);
      setSavedEmployeeSignature(employeeSignature(employeeRows));
      setForecastDates(dates);
      setSelectedDate((current) => dates.includes(current) ? current : dates.at(-1) ?? "");
    } catch (caught) {
      setError(errorText(caught, lang));
      setConfigRows([]);
      setEmployees([]);
      setSavedEmployeeSignature("");
      setForecastDates([]);
    } finally {
      setBusy(null);
    }
  }, [lang]);

  const loadResults = useCallback(async (id: number, portName: string, date: string, silent = false) => {
    if (!portName) return;
    if (!silent) setBusy("results");
    setError(null);
    try {
      const [laneRows, dailyRows, shiftRows] = await Promise.all([
        fetchQmoLanes(id, portName, { date: date || undefined, limit: 1000 }),
        fetchQmoDailyMetrics(id, portName, { date: date || undefined }),
        fetchQmoShifts(id, portName, { date: date || undefined }),
      ]);
      setLanes(laneRows);
      setDailyMetrics(dailyRows);
      setShifts(shiftRows);
    } catch (caught) {
      setError(errorText(caught, lang));
      setLanes([]);
      setDailyMetrics([]);
      setShifts([]);
    } finally {
      if (!silent) setBusy(null);
    }
  }, [lang]);

  useEffect(() => { void loadScenarios(); }, [loadScenarios]);
  useEffect(() => { if (scenarioId != null) void loadScenarioConfig(scenarioId); }, [scenarioId, loadScenarioConfig]);
  useEffect(() => {
    if (scenarioId != null && selectedPort) void loadPortRows(scenarioId, selectedPort);
  }, [loadPortRows, scenarioId, selectedPort]);
  useEffect(() => {
    if (scenarioId != null && selectedPort && selectedDate && selectedScenario?.has_results) {
      void loadResults(scenarioId, selectedPort, selectedDate, true);
    } else {
      setLanes([]);
      setDailyMetrics([]);
      setShifts([]);
    }
  }, [loadResults, scenarioId, selectedDate, selectedPort, selectedScenario?.has_results]);

  const createScenario = async () => {
    setBusy("scenario");
    setError(null);
    setMessage(null);
    try {
      const scenario = await createQmoScenario();
      const rows = await fetchQmoScenarios();
      setScenarios(rows.filter((row) => !row.is_baseline));
      setScenarioId(scenario.id);
      setMessage(t("تم إنشاء خطة موارد جديدة.", "A new resource plan was created."));
    } catch (caught) {
      setError(errorText(caught, lang));
    } finally {
      setBusy(null);
    }
  };

  const saveEmployeeChanges = async () => {
    if (!scenarioId || !canEditEmployees || !hasEmployeeChanges) return;
    const savedRows = new Set(savedEmployeeSignature.split("|"));
    const changedRows = employees.filter((row) => !savedRows.has(`${row.id}:${row.shift1}:${row.shift2}:${row.shift3}`));
    await Promise.all(changedRows.map((row) => updateQmoEmployee(scenarioId, row.id, {
      shift_1: row.shift1,
      shift_2: row.shift2,
      shift_3: row.shift3,
    })));
    setSavedEmployeeSignature(employeeSignature(employees));
  };

  const saveAndCalculate = async () => {
    if (!scenarioId || !selectedPort || !forecastDates.includes(selectedDate)) return;
    setBusy("calculate");
    setError(null);
    setMessage(null);
    try {
      await saveEmployeeChanges();
      const result = await calculateQmoScenario(scenarioId, {
        port_name: selectedPort,
        date: selectedDate || undefined,
      });
      setRunResult(result);
      await loadResults(scenarioId, selectedPort, selectedDate, true);
      setScenarios((rows) => rows.map((scenario) => scenario.id === scenarioId ? { ...scenario, has_results: true } : scenario));
      setMessage(t("تم حفظ الأعداد وتحديث احتياج المنفذ.", "Staffing was saved and the port requirement was updated."));
    } catch (caught) {
      setError(errorText(caught, lang));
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
      setMessage(t("تمت مزامنة توقعات راصد مع بيانات الاحتياج.", "Rased forecasts were synchronized with QMO."));
      await loadScenarios();
    } catch (caught) {
      setError(errorText(caught, lang));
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
      const result = await uploadQmoData({ employee_file: employeeFile ?? undefined, volume_file: volumeFile ?? undefined });
      setScenarioId(result.baseline_id);
      setEmployeeFile(null);
      setVolumeFile(null);
      setMessage(t("تم تحديث البيانات المعتمدة بنجاح.", "The approved data was updated successfully."));
      await loadScenarios();
      await loadScenarioConfig(result.baseline_id);
    } catch (caught) {
      setError(errorText(caught, lang));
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
      if (selectedPort) await loadResults(scenarioId, selectedPort, selectedDate, true);
      setMessage(t("تم تحديث نتائج جميع المنافذ.", "All port results were updated."));
    } catch (caught) {
      setError(errorText(caught, lang));
    } finally {
      setBusy(null);
    }
  };

  const saveConfigRow = async (row: QmoPortConfigRow) => {
    if (!scenarioId || !canEditPortConfig) return;
    setBusy("save-config");
    setError(null);
    try {
      await updateQmoPortConfig(scenarioId, row.id, {
        stage_pct: row.stagePct,
        num_lanes: row.numLanes,
        process_time_sec: row.processTimeSec,
        max_wait_min: row.maxWaitMin,
        lanes_per_employee: row.lanesPerEmployee,
        employee_role: row.employeeRole,
      });
      setMessage(t("تم حفظ إعداد المرحلة.", "Stage settings were saved."));
    } catch (caught) {
      setError(errorText(caught, lang));
    } finally {
      setBusy(null);
    }
  };

  const updateConfigLocal = (id: number, patch: Partial<QmoPortConfigRow>) => setConfigRows((rows) => rows.map((row) => row.id === id ? { ...row, ...patch } : row));
  const updateEmployeeLocal = (id: number, patch: Partial<QmoEmployeeRow>) => setEmployees((rows) => rows.map((row) => row.id === id ? { ...row, ...patch } : row));

  if (adminRequested && !isAdmin) {
    return (
      <main className="qmo-page" dir={lang === "ar" ? "rtl" : "ltr"}>
        <section className="qmo-access-denied" role="alert">
          <h1>{t("هذه الصفحة مخصصة للمشرفين", "Administrator access required")}</h1>
          <p>{t("الرابط لا يمنح صلاحيات إضافية. استخدم حسابًا مخولًا.", "The URL does not grant additional permissions. Use an authorized account.")}</p>
          <Link href="/qmo">{t("العودة إلى تخطيط الموارد", "Back to resource planning")}</Link>
        </section>
      </main>
    );
  }

  const hasResults = lanes.length > 0 || shifts.length > 0 || dailyMetrics.length > 0;

  return (
    <main className="qmo-page" dir={lang === "ar" ? "rtl" : "ltr"}>
      <header className="qmo-header">
        <div className="qmo-title-block">
          <p className="qmo-kicker">QMO</p>
          <h1>{t("تخطيط احتياج المنفذ", "Port resource planning")}</h1>
          <p>{t("حدّث أعداد الموظفين ثم احسب احتياج المسارات والمناوبات.", "Update staffing, then calculate lane and shift requirements.")}</p>
        </div>
        <nav className="qmo-nav" aria-label={t("التنقل", "Navigation")}>
          <Link href="/rased" className="qmo-back-link">{lang === "ar" ? "→" : "←"} {t("العودة إلى راصد", "Back to Rased")}</Link>
          <div className="qmo-language" aria-label={t("اللغة", "Language")}>
            <button type="button" className={lang === "ar" ? "is-active" : ""} onClick={() => setLang("ar")}>العربية</button>
            <button type="button" className={lang === "en" ? "is-active" : ""} onClick={() => setLang("en")}>English</button>
          </div>
        </nav>
      </header>

      <section className="qmo-context" aria-labelledby="qmo-context-title">
        <div className="qmo-context-copy">
          <span className="qmo-step-number">1</span>
          <div><h2 id="qmo-context-title">{t("حدد المنفذ", "Choose the port")}</h2><p>{t("ستُحسب النتائج للمنفذ الظاهر هنا فقط.", "Results will be calculated only for the port shown here.")}</p></div>
        </div>
        <div className="qmo-context-actions">
          <label className="qmo-field qmo-port-field">
            <span>{t("المنفذ", "Port")}</span>
            {isAdmin ? <select value={selectedPort} onChange={(event) => setSelectedPort(event.target.value)} disabled={busy !== null}>{ports.map((port) => <option key={port} value={port}>{portLabel(port, lang)}</option>)}</select> : <strong>{portLabel(selectedPort, lang) || t("منفذك المسجل", "Your assigned port")}</strong>}
          </label>
          <QmoForecastDate key={`${scenarioId}:${selectedPort}`} lang={lang} value={selectedDate} dates={forecastDates} disabled={busy !== null} onChange={setSelectedDate} />
          {scenarios.length > 1 && <label className="qmo-field qmo-plan-field"><span>{t("الخطة المحفوظة", "Saved plan")}</span><select value={scenarioId ?? ""} onChange={(event) => setScenarioId(Number(event.target.value))}>{scenarios.map((scenario) => <option key={scenario.id} value={scenario.id}>{scenarioLabel(scenario, lang)}</option>)}</select></label>}
        </div>
      </section>

      {busy === "loading" && scenarios.length === 0 && <section className="qmo-state" aria-live="polite"><span className="qmo-spinner" aria-hidden />{t("جارٍ تحميل بيانات المنفذ...", "Loading port data...")}</section>}
      {busy !== "loading" && scenarios.length === 0 && !error && <section className="qmo-state qmo-empty-state"><h2>{t("ابدأ خطة موارد جديدة", "Start a new resource plan")}</h2><p>{isAdmin ? t("لا توجد بيانات أساسية معتمدة بعد.", "No approved baseline data is available yet.") : t("أنشئ خطة مرتبطة بمنفذك للبدء.", "Create a plan for your assigned port to begin.")}</p>{!isAdmin && <button type="button" className="qmo-primary" onClick={createScenario} disabled={busy !== null}>{t("بدء خطة جديدة", "Start a new plan")}</button>}</section>}
      {error && <section className="qmo-feedback is-error" role="alert"><strong>{error.summary}</strong><details><summary>{t("التفاصيل الفنية", "Technical details")}</summary><code>{error.detail}</code></details></section>}
      {message && !error && <section className="qmo-feedback is-success" role="status">{message}</section>}

      {scenarioId != null && selectedPort && (
        <section className="qmo-workspace">
          <section className="qmo-staffing" aria-labelledby="qmo-staffing-title">
            <div className="qmo-section-heading">
              <span className="qmo-step-number">2</span>
              <div><h2 id="qmo-staffing-title">{t("راجع الموظفين المتاحين", "Review available staff")}</h2><p>{t("عدّل الرقم عند الحاجة. اتركه كما هو إذا كان صحيحًا.", "Change a number only when needed.")}</p></div>
              {hasEmployeeChanges && <span className="qmo-unsaved">{t("تعديلات غير محفوظة", "Unsaved changes")}</span>}
            </div>
            <div className="qmo-staff-table-wrap">
              <table className="qmo-staff-table">
                <thead><tr><th>{t("المهمة", "Role")}</th>{SHIFT_META.map((shift) => <th key={shift.id}><span>{lang === "ar" ? shift.ar : shift.en}</span><small>{shift.time}</small></th>)}</tr></thead>
                <tbody>
                  {employees.map((row) => <tr key={row.id}><th scope="row">{roleLabel(row.employeeRole, lang)}</th>{SHIFT_META.map((shift) => <td key={shift.id} data-label={`${lang === "ar" ? shift.ar : shift.en} ${shift.time}`}><div className="qmo-number-input"><button type="button" onClick={() => updateEmployeeLocal(row.id, { [shift.key]: Math.max(0, row[shift.key] - 1) })} disabled={!canEditEmployees || busy !== null} aria-label={t(`تقليل ${roleLabel(row.employeeRole, lang)}`, `Decrease ${roleLabel(row.employeeRole, lang)}`)}>−</button><input type="number" min="0" inputMode="numeric" value={row[shift.key]} disabled={!canEditEmployees || busy !== null} onChange={(event) => updateEmployeeLocal(row.id, { [shift.key]: toNumber(event.target.value, row[shift.key]) })} aria-label={`${roleLabel(row.employeeRole, lang)} - ${lang === "ar" ? shift.ar : shift.en}`} /><button type="button" onClick={() => updateEmployeeLocal(row.id, { [shift.key]: row[shift.key] + 1 })} disabled={!canEditEmployees || busy !== null} aria-label={t(`زيادة ${roleLabel(row.employeeRole, lang)}`, `Increase ${roleLabel(row.employeeRole, lang)}`)}>+</button></div></td>)}</tr>)}
                  {employees.length === 0 && <tr><td colSpan={4} className="qmo-empty-cell">{t("لا توجد بيانات موظفين لهذا المنفذ.", "No staffing data is available for this port.")}</td></tr>}
                </tbody>
              </table>
            </div>
            <div className="qmo-calculate-bar"><div><strong>{t("جاهز للحساب؟", "Ready to calculate?")}</strong><span>{t("سيتم حفظ الأعداد وحساب اليوم المحدد فقط.", "Staffing will be saved and only the selected day will be calculated.")}</span></div><button type="button" className="qmo-primary qmo-calculate" onClick={saveAndCalculate} disabled={!scenarioId || !selectedPort || !forecastDates.includes(selectedDate) || busy !== null || employees.length === 0}>{busy === "calculate" ? t("جارٍ الحساب...", "Calculating...") : t("حفظ وحساب الاحتياج", "Save and calculate")}</button></div>
          </section>

          <section className="qmo-results" aria-labelledby="qmo-results-title" aria-busy={busy === "results" || busy === "calculate"}>
            <div className="qmo-section-heading">
              <span className="qmo-step-number">3</span>
              <div><h2 id="qmo-results-title">{t("احتياج الموظفين", "Staffing requirements")}</h2><p>{t("مقارنة الأعداد المتاحة بالاحتياج المتوقع لليوم المحدد", "Available staffing compared with the forecast requirement for the selected day")}</p></div>
            </div>
            {busy === "results" || busy === "calculate" ? <div className="qmo-result-loading"><span className="qmo-spinner" aria-hidden />{t("جارٍ تحديث الاحتياج...", "Updating requirements...")}</div> : shiftSummary.length > 0 ? <>
              {hasEmployeeChanges ? <div className="qmo-no-results" role="status"><strong>{t("تغيّرت أعداد الموظفين", "Staffing numbers have changed")}</strong><p>{t("لم يُحسب الاحتياج لهذه الأعداد بعد.", "Requirements have not been calculated for these numbers yet.")}</p></div> :
                <div className="qmo-staff-comparison">{shiftSummary.map((shift) => {
                  const staffShortage = shift.staffIssueCount > 0;
                  const capacityShortage = shift.capacityIssueCount > 0;
                  const tone = staffShortage ? "critical" : capacityShortage || shift.status !== "normal" ? "warning" : "normal";
                  return <article key={shift.id} className={`qmo-shift-comparison is-${tone}`}>
                    <header>
                      <h3>{shift.label} <span dir="ltr">{shift.time}</span></h3>
                      <span className={`qmo-table-status is-${tone}`}>{staffShortage ? t("نقص موظفين", "Staff shortage") : capacityShortage ? t("طاقة الخدمة غير كافية", "Service capacity shortfall") : shift.status !== "normal" ? t("يحتاج متابعة", "Monitor") : t("الأعداد كافية", "Staffing sufficient")}</span>
                    </header>
                    {staffShortage && shift.bottleneckRole ? <>
                      <p className="qmo-comparison-role">{roleLabel(shift.bottleneckRole, lang)}{shift.staffIssueCount > 1 && <span>{t(" · الأكثر نقصًا؛ يوجد نقص في مهام أخرى أيضًا", " · Largest shortage; other roles are also short")}</span>}</p>
                      <dl className="qmo-staff-counts">
                        <div><dt>{t("المتاح", "Available")}</dt><dd>{formatNumber(shift.bottleneckAvailableStaff, lang)}</dd></div>
                        <div><dt>{t("المطلوب حسب التوقع", "Forecast requirement")}</dt><dd>{formatNumber(shift.bottleneckRequiredStaff, lang)}</dd></div>
                        <div className="qmo-staff-shortfall"><dt>{t("النقص", "Shortfall")}</dt><dd>{formatNumber(shift.bottleneckStaffGap, lang)}</dd></div>
                      </dl>
                    </> : <p className="qmo-staff-sufficient">{staffShortage ? t("يوجد نقص في الموظفين، لكن تفاصيل المهمة غير متاحة.", "There is a staffing shortage, but role details are unavailable.") : t("أعداد الموظفين تغطي الاحتياج المحسوب.", "Staffing covers the calculated requirement.")}</p>}
                    {capacityShortage && shift.bottleneckStage && <details className="qmo-capacity-explanation">
                      <summary>{t("تفاصيل احتياج الخدمة", "Service capacity details")}</summary>
                      <p>{stageLabel(shift.bottleneckStage, lang)} · {laneLabel(shift.bottleneckLaneType ?? "", lang)} {directionLabel(shift.bottleneckDirection ?? "", lang)}</p>
                      <p>{t(`نقاط الخدمة المسجلة: ${formatNumber(shift.bottleneckAvailableLanes, lang)}. الاحتياج المحسوب: ${formatNumber(shift.bottleneckRequiredLanes, lang)}.`, `Configured service points: ${formatNumber(shift.bottleneckAvailableLanes, lang)}. Calculated requirement: ${formatNumber(shift.bottleneckRequiredLanes, lang)}.`)}</p>
                      <p>{t("هذه نقاط خدمة لهذه المرحلة، وليست مسارات المنفذ. زيادة الموظفين وحدها لا تعالج نقص نقاط الخدمة.", "These are service points for this stage, not port lanes. Adding staff alone does not resolve a service-point shortfall.")}</p>
                    </details>}
                  </article>;
                })}</div>}
            </> : <div className="qmo-no-results"><strong>{t("احسب احتياج اليوم", "Calculate this day's requirements")}</strong><p>{t("راجع أعداد الموظفين ثم اضغط «حفظ وحساب الاحتياج» لعرض نتيجة صحيحة ومحدثة.", "Review staffing, then select “Save and calculate” for a current result.")}</p></div>}
          </section>
        </section>
      )}

      {hasResults && scenarioId != null && selectedPort && (
        <details className="qmo-details">
          <summary>{t("عرض تفاصيل الحساب", "View calculation details")}</summary>
          <div className="qmo-detail-content">
            <div className="qmo-detail-toolbar"><div className="qmo-tabs" role="tablist" aria-label={t("نوع التفاصيل", "Detail type")}><button type="button" className={detailTab === "shifts" ? "is-active" : ""} onClick={() => setDetailTab("shifts")}>{t("المناوبات", "Shifts")}</button><button type="button" className={detailTab === "lanes" ? "is-active" : ""} onClick={() => setDetailTab("lanes")}>{t("الساعات", "Hours")}</button><button type="button" className={detailTab === "daily" ? "is-active" : ""} onClick={() => setDetailTab("daily")}>{t("الأيام", "Days")}</button></div></div>
            <div className="qmo-table-wrap">
              {detailTab === "shifts" && <table className="qmo-table"><thead><tr><th>{t("المناوبة", "Shift")}</th><th>{t("المهمة الأكثر نقصًا", "Role with largest shortage")}</th><th>{t("المتاح", "Available")}</th><th>{t("المطلوب حسب التوقع", "Forecast requirement")}</th><th>{t("النقص", "Shortfall")}</th></tr></thead><tbody>{shiftSummary.map((shift) => <tr key={shift.id}><td>{shift.label}</td><td>{shift.bottleneckRole ? roleLabel(shift.bottleneckRole, lang) : t("لا يوجد نقص", "No shortage")}</td><td>{shift.bottleneckRole ? formatNumber(shift.bottleneckAvailableStaff, lang) : "—"}</td><td>{shift.bottleneckRole ? formatNumber(shift.bottleneckRequiredStaff, lang) : "—"}</td><td>{formatNumber(shift.bottleneckStaffGap, lang)}</td></tr>)}</tbody></table>}
              {detailTab === "lanes" && <table className="qmo-table"><thead><tr><th>{t("الساعة", "Hour")}</th><th>{t("التدفق", "Flow")}</th><th>{t("المرحلة", "Stage")}</th><th>{t("الحركة", "Volume")}</th><th>{t("نقاط المعالجة المتاحة", "Available processing points")}</th><th>{t("الاحتياج المحسوب", "Calculated need")}</th><th>{t("الموظفون", "Staff")}</th><th>{t("الحالة", "Status")}</th></tr></thead><tbody>{visibleLanes.map((row, index) => <tr key={`${row.hour}-${row.stage}-${index}`}><td>{String(row.hour).padStart(2, "0")}:00</td><td>{laneLabel(row.laneType, lang)} · {directionLabel(row.direction, lang)}</td><td>{stageLabel(row.stage, lang)}</td><td>{formatNumber(row.stageVolume, lang)}</td><td>{formatNumber(row.availableLanes, lang)}</td><td>{formatNumber(row.requiredLanes, lang)}</td><td>{formatNumber(row.employeesAssigned, lang)}</td><td><span className={`qmo-table-status is-${statusKey(row.status)}`}>{statusLabel(row.status, lang)}</span></td></tr>)}</tbody></table>}
              {detailTab === "daily" && <table className="qmo-table"><thead><tr><th>{t("التدفق", "Flow")}</th><th>{t("الاتجاه", "Direction")}</th><th>{t("متوسط المعالجة", "Average process")}</th><th>{t("متوسط الانتظار", "Average wait")}</th></tr></thead><tbody>{visibleDaily.map((row, index) => <tr key={`${row.laneType}-${row.direction}-${index}`}><td>{laneLabel(row.laneType, lang)}</td><td>{directionLabel(row.direction, lang)}</td><td>{formatNumber(row.processTimeMean, lang, 1)}</td><td>{formatNumber(row.waitTimeMean, lang, 1)}</td></tr>)}</tbody></table>}
            </div>
          </div>
        </details>
      )}

      {isAdmin && scenarioId != null && (
        <details className="qmo-details qmo-admin-details">
          <summary>{t("إعدادات المشرف المتقدمة", "Advanced administrator settings")}</summary>
          <div className="qmo-admin-content">
            <section className="qmo-admin-actions"><div><h2>{t("مصادر البيانات", "Data sources")}</h2><p>{t("هذه الإجراءات تغيّر البيانات المعتمدة. استخدمها فقط عند تحديث المصدر.", "These actions change approved data. Use them only when source data changes.")}</p></div><div className="qmo-upload-grid"><label className="qmo-file-field"><span>{t("ملف مناوبات الموظفين", "Employee shifts file")}</span><input type="file" accept=".csv,text/csv" onChange={(event) => setEmployeeFile(event.target.files?.[0] ?? null)} /></label><label className="qmo-file-field"><span>{t("ملف الحركة بالساعة", "Hourly volume file")}</span><input type="file" accept=".csv,text/csv" onChange={(event) => setVolumeFile(event.target.files?.[0] ?? null)} /></label><button type="button" onClick={uploadInputs} disabled={busy !== null || (!employeeFile && !volumeFile)}>{t("رفع الملفات", "Upload files")}</button><button type="button" onClick={syncVolume} disabled={busy !== null}>{t("مزامنة توقعات راصد", "Sync Rased forecasts")}</button><button type="button" onClick={calculateAll} disabled={busy !== null}>{t("حساب جميع المنافذ", "Calculate all ports")}</button></div></section>
            <section className="qmo-capacity-settings"><div className="qmo-section-heading"><div><h2>{t("إعداد مراحل المعالجة", "Processing-stage settings")}</h2><p>{t("إعداد تقني متقدم. لا تعدّله أثناء الاستخدام اليومي.", "Advanced technical setup. Do not change it during daily operation.")}</p></div></div><div className="qmo-table-wrap qmo-capacity-table-wrap"><table className="qmo-table qmo-capacity-table"><thead><tr><th>{t("المسار", "Track")}</th><th>{t("المرحلة", "Stage")}</th><th>{t("المسارات", "Lanes")}</th><th>{t("زمن المعالجة", "Process sec")}</th><th>{t("أقصى انتظار", "Max wait")}</th><th>{t("مسار/موظف", "Lanes/staff")}</th><th>{t("الدور", "Role")}</th><th></th></tr></thead><tbody>{configRows.map((row) => <tr key={row.id}><td>{laneLabel(row.laneType, lang)} · {directionLabel(row.direction, lang)}</td><td>{stageLabel(row.stage, lang)}</td><td><input type="number" value={row.numLanes} disabled={!canEditPortConfig} onChange={(event) => updateConfigLocal(row.id, { numLanes: toNumber(event.target.value, row.numLanes) })} /></td><td><input type="number" value={row.processTimeSec} disabled={!canEditPortConfig} onChange={(event) => updateConfigLocal(row.id, { processTimeSec: toNumber(event.target.value, row.processTimeSec) })} /></td><td><input type="number" value={row.maxWaitMin} disabled={!canEditPortConfig} onChange={(event) => updateConfigLocal(row.id, { maxWaitMin: toNumber(event.target.value, row.maxWaitMin) })} /></td><td><input type="number" value={row.lanesPerEmployee} disabled={!canEditPortConfig} onChange={(event) => updateConfigLocal(row.id, { lanesPerEmployee: toNumber(event.target.value, row.lanesPerEmployee) })} /></td><td><input value={row.employeeRole ?? ""} disabled={!canEditPortConfig} onChange={(event) => updateConfigLocal(row.id, { employeeRole: event.target.value || null })} /></td><td><button type="button" disabled={!canEditPortConfig || busy !== null} onClick={() => saveConfigRow(row)}>{t("حفظ", "Save")}</button></td></tr>)}</tbody></table></div></section>

            <QmoRosterRulesEditor portName={selectedPort} lang={lang} canEdit={canEditPortConfig} />

            <section className="qmo-capacity-settings"><div className="qmo-section-heading"><h2>{t("جدول المناوبات المُولَّد", "Generated shift roster")}</h2></div>
              <QmoShiftRosterTable portName={selectedPort} lang={lang} canGenerate={canEditPortConfig} />
            </section>
          </div>
        </details>
      )}

      {runResult && <p className="qmo-run-note">{t(`تم حساب ${runResult.dates_processed} يوم بنجاح`, `${runResult.dates_processed} day calculated successfully`)}</p>}
    </main>
  );
}

export default function QmoPage() {
  return <RasedAuthGate><Suspense fallback={<main className="qmo-page"><section className="qmo-state">Loading QMO...</section></main>}><QmoWorkspace /></Suspense></RasedAuthGate>;
}
