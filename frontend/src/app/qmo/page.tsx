"use client";

import "./qmo.css";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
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
  | "save-employee"
  | "calculate"
  | "preview"
  | null;

type PreviewTab = "lanes" | "daily" | "shifts";

function toNumber(value: string, fallback: number) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function scenarioLabel(scenario: QmoScenario) {
  return scenario.is_baseline ? `Baseline #${scenario.id}` : `Scenario #${scenario.id}`;
}

export default function QmoPage() {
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

  const selectedScenario = useMemo(
    () => scenarios.find((s) => s.id === scenarioId) ?? null,
    [scenarioId, scenarios],
  );
  const canEdit = !!selectedScenario && !selectedScenario.is_baseline;
  const ports = useMemo(
    () => Array.from(new Set(allConfig.map((row) => row.portName))).sort(),
    [allConfig],
  );

  const loadScenarios = useCallback(async () => {
    setBusy("loading");
    setError(null);
    try {
      const rows = await fetchQmoScenarios();
      setScenarios(rows);
      setScenarioId((current) => current ?? rows.find((s) => !s.is_baseline)?.id ?? rows[0]?.id ?? null);
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(null);
    }
  }, []);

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
      setScenarios(rows);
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

  const saveConfigRow = async (row: QmoPortConfigRow) => {
    if (!scenarioId || !canEdit) return;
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
      setMessage("Config row saved");
      await loadPortRows(scenarioId, selectedPort);
      await loadScenarios();
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(null);
    }
  };

  const saveEmployeeRow = async (row: QmoEmployeeRow) => {
    if (!scenarioId || !canEdit) return;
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
          <p className="qmo-kicker">QMO Manager</p>
          <h1>Scenario configuration and calculation</h1>
        </div>
        <nav className="qmo-nav">
          <Link href="/rased">Rased map</Link>
          <Link href="/admin">Admin</Link>
        </nav>
      </header>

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

        <button type="button" onClick={createScenario} disabled={busy !== null}>
          New scenario
        </button>
        <button type="button" onClick={syncVolume} disabled={busy !== null}>
          Sync Rased volume
        </button>
        <button type="button" className="qmo-primary" onClick={calculate} disabled={!scenarioId || !selectedPort || busy !== null}>
          Calculate and save
        </button>
      </section>

      {(message || error || selectedScenario?.is_baseline) && (
        <section className={`qmo-alert ${error ? "is-error" : selectedScenario?.is_baseline ? "is-warn" : "is-ok"}`}>
          {error ?? message ?? "Baseline is read-only in this screen. Create a scenario to save manager edits."}
        </section>
      )}

      <section className="qmo-grid">
        <div className="qmo-panel">
          <div className="qmo-section-head">
            <div>
              <p className="qmo-kicker">Capacity config</p>
              <h2>Port stages and lanes</h2>
            </div>
            <span>{configRows.length} rows</span>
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
                        disabled={!canEdit}
                        onChange={(e) => updateConfigLocal(row.id, { stagePct: toNumber(e.target.value, row.stagePct) })}
                      />
                    </td>
                    <td>
                      <input
                        type="number"
                        value={row.numLanes}
                        disabled={!canEdit}
                        onChange={(e) => updateConfigLocal(row.id, { numLanes: toNumber(e.target.value, row.numLanes) })}
                      />
                    </td>
                    <td>
                      <input
                        type="number"
                        value={row.processTimeSec}
                        disabled={!canEdit}
                        onChange={(e) => updateConfigLocal(row.id, { processTimeSec: toNumber(e.target.value, row.processTimeSec) })}
                      />
                    </td>
                    <td>
                      <input
                        type="number"
                        value={row.maxWaitMin}
                        disabled={!canEdit}
                        onChange={(e) => updateConfigLocal(row.id, { maxWaitMin: toNumber(e.target.value, row.maxWaitMin) })}
                      />
                    </td>
                    <td>
                      <input
                        type="number"
                        value={row.lanesPerEmployee}
                        disabled={!canEdit}
                        onChange={(e) => updateConfigLocal(row.id, { lanesPerEmployee: toNumber(e.target.value, row.lanesPerEmployee) })}
                      />
                    </td>
                    <td>
                      <input
                        value={row.employeeRole ?? ""}
                        disabled={!canEdit}
                        onChange={(e) => updateConfigLocal(row.id, { employeeRole: e.target.value || null })}
                      />
                    </td>
                    <td>
                      <button type="button" disabled={!canEdit || busy !== null} onClick={() => saveConfigRow(row)}>
                        Save
                      </button>
                    </td>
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
                        disabled={!canEdit}
                        onChange={(e) => updateEmployeeLocal(row.id, { shift1: toNumber(e.target.value, row.shift1) })}
                      />
                    </td>
                    <td>
                      <input
                        type="number"
                        value={row.shift2}
                        disabled={!canEdit}
                        onChange={(e) => updateEmployeeLocal(row.id, { shift2: toNumber(e.target.value, row.shift2) })}
                      />
                    </td>
                    <td>
                      <input
                        type="number"
                        value={row.shift3}
                        disabled={!canEdit}
                        onChange={(e) => updateEmployeeLocal(row.id, { shift3: toNumber(e.target.value, row.shift3) })}
                      />
                    </td>
                    <td>
                      <button type="button" disabled={!canEdit || busy !== null} onClick={() => saveEmployeeRow(row)}>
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
