"use client";

import { useState, type FormEvent } from "react";
import { uploadQmoResources, type ResourceUploadResult } from "@/lib/api/rased-api";

export default function ResourceUpload() {
  const [port, setPort] = useState<File | null>(null);
  const [employee, setEmployee] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ResourceUploadResult | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setResult(null);
    if ([port, employee].some(file => file && !file.name.toLowerCase().endsWith(".csv"))) {
      setError("Please select CSV files.");
      return;
    }
    setBusy(true);
    try {
      setResult(await uploadQmoResources(port, employee));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="rased-admin-section">
      <h2>Port Capacity &amp; Employee Defaults</h2>
      <p className="rased-admin-desc">
        Upload real_port and real_employee CSV files for all ports (up to 10 MB each).
        Each selected file replaces the entire corresponding baseline dataset, including all existing ports.
        Include every port you want to retain. You can upload either file or both together.
        New scenarios use these values; existing custom scenarios retain their settings.
        Recalculate the baseline in the QMO workspace after uploading to refresh operational results.
      </p>
      <form onSubmit={submit}>
        <p><label htmlFor="real-port">real_port — port capacity and processing times</label></p>
        <input id="real-port" type="file" accept=".csv" disabled={busy}
          onChange={event => { setPort(event.target.files?.[0] ?? null); setResult(null); setError(null); }} />
        <p><label htmlFor="real-employee">real_employee — employees by role and shift</label></p>
        <input id="real-employee" type="file" accept=".csv" disabled={busy}
          onChange={event => { setEmployee(event.target.files?.[0] ?? null); setResult(null); setError(null); }} />
        <p><button className="rased-admin-diag-btn" type="submit" disabled={busy || (!port && !employee)}>
          {busy ? "Uploading…" : "Upload & overwrite defaults"}
        </button></p>
      </form>
      <details className="rased-admin-desc">
        <summary>Required CSV columns</summary>
        <p>real_port:</p>
        <code style={{ whiteSpace: "pre-wrap" }}>Port Name, Lane Type (Trucks / Passenger Vehicles), Journey Direction, Type/Track, Stage in correct order, % of vehicles to complete this stage (% of total), Number of Lanes, Time Spent on Process (seconds), Maximum Acceptable Wait Time (Minutes), Lanes/Vehicles  handled per employee, Employee Roles</code>
        <p>real_employee:</p>
        <code>Port Name, Employee Roles, Shift 1, Shift 2, Shift 3</code>
        <p>Use the same port names and employee roles as your QMO data. Lane and shift counts must be nonnegative whole numbers. Processing time and lanes per employee must be positive.</p>
      </details>
      {error && <div className="rased-admin-alert is-error" role="alert"><strong>Upload failed</strong><p>{error}</p></div>}
      {result && <div className="rased-admin-alert is-success" role="status">
        <strong>Defaults updated for {result.ports.length} ports</strong>
        {result.port_config_rows !== null && <p>{result.port_config_rows.toLocaleString()} port configuration rows imported.</p>}
        {result.employee_rows !== null && <p>{result.employee_rows.toLocaleString()} employee rows imported.</p>}
        <p>Baseline #{result.baseline_id}. Recalculate it in the QMO workspace to apply the new capacity and staffing to results.</p>
      </div>}
    </section>
  );
}
