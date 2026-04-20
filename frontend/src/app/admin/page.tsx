"use client";

import "./admin.css";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  checkHealth,
  uploadExcel,
  fetchPortSummaries,
  type HealthStatus,
  type PortSummary,
  type UploadResult,
} from "@/lib/api/rased-api";

type Status = "idle" | "uploading" | "success" | "error";

export default function AdminPage() {
  const [health, setHealth] = useState<HealthStatus | null>(null);
  const [healthErr, setHealthErr] = useState<string | null>(null);
  const [status, setStatus] = useState<Status>("idle");
  const [result, setResult] = useState<UploadResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ports, setPorts] = useState<PortSummary[]>([]);
  const [dragOver, setDragOver] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  // Check backend health on mount.
  useEffect(() => {
    checkHealth()
      .then((h) => {
        setHealth(h);
        setHealthErr(null);
        if (h.data_loaded) {
          fetchPortSummaries().then(setPorts).catch(() => {});
        }
      })
      .catch((e) => setHealthErr(String(e)));
  }, []);

  const handleFile = useCallback(async (file: File) => {
    if (!file.name.match(/\.(xlsx?|csv)$/i)) {
      setError("Please upload an .xlsx, .xls, or .csv file.");
      return;
    }
    setStatus("uploading");
    setError(null);
    setResult(null);
    try {
      const res = await uploadExcel(file);
      setResult(res);
      setStatus("success");
      // Refresh summaries.
      const h = await checkHealth();
      setHealth(h);
      const s = await fetchPortSummaries();
      setPorts(s);
    } catch (e: unknown) {
      setError(String(e));
      setStatus("error");
    }
  }, []);

  const onDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      setDragOver(false);
      const file = e.dataTransfer.files?.[0];
      if (file) handleFile(file);
    },
    [handleFile]
  );

  const onFileChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (file) handleFile(file);
    },
    [handleFile]
  );

  return (
    <div className="rased-admin">
      <header className="rased-admin-header">
        <div className="rased-admin-header-inner">
          <h1 className="rased-admin-title">
            Rased Admin
            <span className="rased-admin-badge">بوابة الإدارة</span>
          </h1>
          <Link href="/rased" className="rased-admin-link">
            ← {" "} الخريطة / Map
          </Link>
        </div>
      </header>

      <main className="rased-admin-main">
        {/* Backend status */}
        <section className="rased-admin-section">
          <h2>Backend Status</h2>
          {healthErr ? (
            <div className="rased-admin-alert is-error">
              <strong>Backend unreachable</strong>
              <p>{healthErr}</p>
              <p className="rased-admin-hint">
                Make sure the backend is running on port 8080:
                <code>uvicorn app.main:app --port 8080</code>
              </p>
            </div>
          ) : health ? (
            <div className={`rased-admin-alert ${health.data_loaded ? "is-success" : "is-warn"}`}>
              <strong>{health.data_loaded ? "✓ Data loaded" : "⚠ No data uploaded yet"}</strong>
              {health.data_loaded && <p>{health.rows.toLocaleString()} rows in memory</p>}
            </div>
          ) : (
            <div className="rased-admin-alert is-loading">Checking backend…</div>
          )}
        </section>

        {/* Upload area */}
        <section className="rased-admin-section">
          <h2>Upload Traffic Data</h2>
          <p className="rased-admin-desc">
            Upload the forecasting Excel file (.xlsx) from the data team.
            This replaces any previously uploaded data.
          </p>

          <div
            className={`rased-admin-dropzone ${dragOver ? "is-dragover" : ""} ${status === "uploading" ? "is-loading" : ""}`}
            onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
            onDragLeave={() => setDragOver(false)}
            onDrop={onDrop}
            onClick={() => fileRef.current?.click()}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => { if (e.key === "Enter") fileRef.current?.click(); }}
          >
            <input
              ref={fileRef}
              type="file"
              accept=".xlsx,.xls,.csv"
              onChange={onFileChange}
              className="rased-admin-file-input"
              aria-label="Upload Excel file"
            />

            {status === "uploading" ? (
              <div className="rased-admin-spinner" />
            ) : (
              <>
                <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                  <polyline points="17 8 12 3 7 8" />
                  <line x1="12" y1="3" x2="12" y2="15" />
                </svg>
                <span className="rased-admin-drop-label">
                  Drag & drop Excel file here — or click to browse
                </span>
                <span className="rased-admin-drop-hint">.xlsx / .csv</span>
              </>
            )}
          </div>

          {/* Result */}
          {status === "success" && result && (
            <div className="rased-admin-alert is-success">
              <strong>✓ Upload successful</strong>
              <div className="rased-admin-result-grid">
                <div className="rased-admin-result-item">
                  <span className="rased-admin-result-val">{result.rows_parsed.toLocaleString()}</span>
                  <span className="rased-admin-result-lbl">Rows parsed</span>
                </div>
                <div className="rased-admin-result-item">
                  <span className="rased-admin-result-val">{result.ports_found}</span>
                  <span className="rased-admin-result-lbl">Ports found</span>
                </div>
                <div className="rased-admin-result-item">
                  <span className="rased-admin-result-val">{result.date_range}</span>
                  <span className="rased-admin-result-lbl">Date range</span>
                </div>
                <div className="rased-admin-result-item">
                  <span className="rased-admin-result-val">{result.segments.join(", ")}</span>
                  <span className="rased-admin-result-lbl">Segments</span>
                </div>
              </div>
            </div>
          )}

          {status === "error" && error && (
            <div className="rased-admin-alert is-error">
              <strong>✗ Upload failed</strong>
              <p>{error}</p>
            </div>
          )}
        </section>

        {/* Port summaries */}
        {ports.length > 0 && (
          <section className="rased-admin-section">
            <h2>Port Summaries</h2>
            <p className="rased-admin-desc">
              Aggregated from the uploaded data. Sorted by total volume (highest first).
            </p>
            <div className="rased-admin-table-wrap">
              <table className="rased-admin-table">
                <thead>
                  <tr>
                    <th>Port</th>
                    <th>Code</th>
                    <th>Segment</th>
                    <th>Direction</th>
                    <th>Days</th>
                    <th>Date Range</th>
                    <th>Total Vol.</th>
                    <th>Avg / Day</th>
                    <th>Max / Day</th>
                  </tr>
                </thead>
                <tbody>
                  {ports.map((p, i) => (
                    <tr key={i}>
                      <td className="rased-admin-td-name">{p.port_name}</td>
                      <td>{p.port_cd}</td>
                      <td>{p.segment}</td>
                      <td>{p.arrival} → {p.departure}</td>
                      <td>{p.days_count.toLocaleString()}</td>
                      <td className="rased-admin-td-range">{p.date_min} → {p.date_max}</td>
                      <td className="rased-admin-td-num">{Math.round(p.total_volume).toLocaleString()}</td>
                      <td className="rased-admin-td-num">{p.avg_daily_volume.toLocaleString()}</td>
                      <td className="rased-admin-td-num">{Math.round(p.max_daily_volume).toLocaleString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {/* What's connected vs not */}
        <section className="rased-admin-section">
          <h2>Data Coverage</h2>
          <div className="rased-admin-coverage">
            <div className="rased-admin-cov-col">
              <h3 className="is-connected">✓ Connected to real data</h3>
              <ul>
                <li>Daily VOLUME per port per date</li>
                <li>Heatmap intensity (from volume)</li>
                <li>Historical trend chart ("Actual" line)</li>
                <li>Port metadata (name, coordinates, direction)</li>
                <li>Weather data (TAVG, TMIN, TMAX, WSPD)</li>
                <li>Calendar flags (Ramadan, Eid, holidays)</li>
                <li>Segment (passengers / cargo)</li>
              </ul>
            </div>
            <div className="rased-admin-cov-col">
              <h3 className="is-simulated">✗ Still simulated (not in Excel)</h3>
              <ul>
                <li>Hourly breakdown — data is daily only</li>
                <li>Car / truck / bus split — VOLUME is one total</li>
                <li>Passenger count — no separate column</li>
                <li>Inbound vs outbound — single VOLUME</li>
                <li>QMO shifts & staffing — no staffing data</li>
                <li>Lane allocations — no lane data</li>
                <li>Prediction line — needs ML model output</li>
                <li>Real-time snapshot — data is daily batch</li>
              </ul>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
