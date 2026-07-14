"use client";

import "./qmo.css";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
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
  return Number.isFinite(n) ? n : fallback;
}

function scenarioLabel(scenario: QmoScenario) {
  return scenario.is_baseline ? `Baseline #${scenario.id}` : `Scenario #${scenario.id}`;
}

function QmoWorkspace() {
  const searchParams = useSearchParams();
  const adminMode = searchParams.get("mode") === "admin";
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
      setMessage(`Scenario #${scenario.id} created`);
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
      setMessage("Rased volume synced into QMO inputs");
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
      setMessage("Employee shifts saved");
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
      setMessage("Baseline port configuration saved");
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
      setMessage("Calculation saved");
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

  return (
    <main className="qmo-page">
      <header className="qmo-header">
        <div>
          <p className="qmo-kicker">{adminMode ? "QMO Admin" : "QMO Manager"}</p>
          <h1>{adminMode ? "Baseline configuration and calculation" : "Employee scenarios and calculation"}</h1>
        </div>
        <nav className="qmo-nav">
          <Link href="/rased">Rased map</Link>
          <Link href={adminMode ? "/qmo" : "/admin/qmo"}>{adminMode ? "Manager scenarios" : "Admin baseline"}</Link>
        </nav>
      </header>

      {adminMode && <section className="qmo-panel qmo-upload-panel" aria-label="QMO data upload">
        <div className="qmo-section-head">
          <div>
            <p className="qmo-kicker">Admin inputs</p>
            <h2>Upload employee and volume data</h2>
          </div>
          <span>CSV files</span>
        </div>
        <div className="qmo-upload-grid">
          <label><span>Employee shifts</span><input type="file" accept=".csv,text/csv" onChange={(e) => setEmployeeFile(e.target.files?.[0] ?? null)} /></label>
          <label><span>Hourly volume</span><input type="file" accept=".csv,text/csv" onChange={(e) => setVolumeFile(e.target.files?.[0] ?? null)} /></label>
          <button type="button" className="qmo-primary" onClick={uploadInputs} disabled={busy !== null || (!employeeFile && !volumeFile)}>
            Upload to baseline
          </button>
        </div>
        <p className="qmo-upload-help">Uploading a file replaces that baseline dataset. Files left empty remain unchanged.</p>
      </section>}

      <section className="qmo-toolbar" aria-label="Scenario controls">
        <label>
          <span>Scenario</span>
          <select
            value={scenarioId ?? ""}
            onChange={(e) => setScenarioId(Number(e.target.value))}
            disabled={busy === "loading"}
          >
            {scenarios.map((scenario) => (
              <option key={scenario.id} value={scenario.id}>
                {scenarioLabel(scenario)} {scenario.has_results ? "saved" : "empty"}
              </option>
            ))}
          </select>
        </label>

        <label>
          <span>Port</span>
          <select value={selectedPort} onChange={(e) => setSelectedPort(e.target.value)}>
            {ports.map((port) => (
              <option key={port} value={port}>{port}</option>
            ))}
          </select>
        </label>

        {!adminMode && <button type="button" onClick={createScenario} disabled={busy !== null}>
          New scenario
        </button>}
        {adminMode && <button type="button" onClick={syncVolume} disabled={busy !== null}>
          Sync Rased volume
        </button>}
        <button type="button" className="qmo-primary" onClick={calculate} disabled={!scenarioId || !selectedPort || busy !== null}>
          Run selected port
        </button>
        {adminMode && <button type="button" className="qmo-primary" onClick={calculateAll} disabled={!scenarioId || busy !== null}>
          Run all ports
        </button>}
      </section>

      {(message || error || adminMode) && (
        <section className={`qmo-alert ${error ? "is-error" : selectedScenario?.is_baseline ? "is-warn" : "is-ok"}`}>
          {error ?? message ?? "Admin baseline changes become defaults copied into new manager scenarios."}
        </section>
      )}

      <section className="qmo-grid">
        <div className="qmo-panel">
          <div className="qmo-section-head">
            <div>
              <p className="qmo-kicker">Capacity config</p>
              <h2>Port stages and lanes</h2>
            </div>
            <span>{configRows.length} rows · {canEditPortConfig ? "admin editable" : "read only"}</span>
          </div>
          <div className="qmo-table-wrap">
            <table className="qmo-table">
              <thead>
                <tr>
                  <th>Track</th>
                  <th>Stage</th>
                  <th>Stage %</th>
                  <th>Lanes</th>
                  <th>Process sec</th>
                  <th>Max wait</th>
                  <th>Lanes / emp</th>
                  <th>Role</th>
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
                    <td>{canEditPortConfig ? <button type="button" disabled={busy !== null} onClick={() => saveConfigRow(row)}>Save</button> : <span aria-label="Read only">Locked</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="qmo-panel">
          <div className="qmo-section-head">
            <div>
              <p className="qmo-kicker">Staffing</p>
              <h2>Employee shifts</h2>
            </div>
            <span>{employees.length} roles</span>
          </div>
          <div className="qmo-table-wrap">
            <table className="qmo-table">
              <thead>
                <tr>
                  <th>Role</th>
                  <th>Shift 1</th>
                  <th>Shift 2</th>
                  <th>Shift 3</th>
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
                        Save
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
            <p className="qmo-kicker">Saved outputs</p>
            <h2>Calculation preview</h2>
          </div>
          {runResult && (
            <span>
              {runResult.lanes_rows} lanes / {runResult.daily_metrics_rows} daily / {runResult.shift_summary_rows} shifts
            </span>
          )}
        </div>

        <div className="qmo-preview-controls">
          <div className="qmo-tabs">
            <button type="button" className={tab === "lanes" ? "is-active" : ""} onClick={() => setPreviewTab("lanes")}>Lanes</button>
            <button type="button" className={tab === "daily" ? "is-active" : ""} onClick={() => setPreviewTab("daily")}>Daily</button>
            <button type="button" className={tab === "shifts" ? "is-active" : ""} onClick={() => setPreviewTab("shifts")}>Shifts</button>
          </div>
          <label>
            <span>Date</span>
            <input value={dateFilter} placeholder="2026-07-05" onChange={(e) => setDateFilter(e.target.value)} />
          </label>
          <label>
            <span>Hour</span>
            <input type="number" value={hourFilter} onChange={(e) => setHourFilter(e.target.value)} />
          </label>
          <button type="button" onClick={() => loadPreview()} disabled={busy !== null}>Refresh</button>
        </div>

        <div className="qmo-table-wrap">
          {tab === "lanes" && (
            <table className="qmo-table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Hour</th>
                  <th>Stage</th>
                  <th>Volume</th>
                  <th>Lanes</th>
                  <th>Staff</th>
                  <th>Status</th>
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
              </tbody>
            </table>
          )}

          {tab === "daily" && (
            <table className="qmo-table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Track</th>
                  <th>Direction</th>
                  <th>Process median</th>
                  <th>Process mean</th>
                  <th>Wait median</th>
                  <th>Wait mean</th>
                  <th>Wait % mean</th>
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
              </tbody>
            </table>
          )}

          {tab === "shifts" && (
            <table className="qmo-table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Shift</th>
                  <th>Track</th>
                  <th>Direction</th>
                  <th>Lanes</th>
                  <th>Staff</th>
                  <th>Utilization</th>
                  <th>Status</th>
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
    <Suspense fallback={<main className="qmo-page">Loading QMO…</main>}>
      <QmoWorkspace />
    </Suspense>
  );
}
