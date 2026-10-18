"use client";

import "./admin.css";
import ResourceUpload from "./ResourceUpload";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { RasedAuthGate } from "@/lib/auth/RasedAuthGate";
import {
  checkHealth,
  isIngestReceipt,
  uploadAny,
  uploadExcel,
  uploadActuals,
  uploadAligned,
  uploadEvents,
  uploadQmoLanes,
  fetchPortSummaries,
  fetchDataQuality,
  fetchDataDump,
  type ActualsUploadResult,
  type AlignedUploadResult,
  type EventsUploadResult,
  type HealthStatus,
  type IngestReceipt,
  type QmoLanesUploadResult,
  type PortSummary,
  type UploadResult,
} from "@/lib/api/rased-api";

function downloadJson(filename: string, payload: unknown) {
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

type Status = "idle" | "uploading" | "success" | "error";

export default function AdminPage() {
  return (
    <RasedAuthGate>
      <AdminPageContent />
    </RasedAuthGate>
  );
}

function AdminPageContent() {
  const buildLabel =
    process.env.NEXT_PUBLIC_RASED_IMAGE_TAG ??
    process.env.NEXT_PUBLIC_RASED_BUILD_SHA ??
    "dev";
  const basePath = (process.env.NEXT_PUBLIC_RASED_BASE_PATH ?? "").replace(/\/+$/, "");

  const [health, setHealth] = useState<HealthStatus | null>(null);
  const [redirectNote, setRedirectNote] = useState<string | null>(null);
  const [healthErr, setHealthErr] = useState<string | null>(null);
  const [status, setStatus] = useState<Status>("idle");
  const [result, setResult] = useState<UploadResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ports, setPorts] = useState<PortSummary[]>([]);
  const [dragOver, setDragOver] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  // Actuals upload state (separate second channel)
  const [actStatus, setActStatus] = useState<Status>("idle");
  const [actResult, setActResult] = useState<ActualsUploadResult | null>(null);
  const [actError, setActError] = useState<string | null>(null);
  const [actDragOver, setActDragOver] = useState(false);
  const actFileRef = useRef<HTMLInputElement>(null);

  // Aligned canonical forecast upload state (third channel)
  const [alStatus, setAlStatus] = useState<Status>("idle");
  const [alResult, setAlResult] = useState<AlignedUploadResult | null>(null);
  const [alError, setAlError] = useState<string | null>(null);
  const [alDragOver, setAlDragOver] = useState(false);
  const alFileRef = useRef<HTMLInputElement>(null);

  // Events / holidays upload state (fourth channel)
  const [evStatus, setEvStatus] = useState<Status>("idle");
  const [evResult, setEvResult] = useState<EventsUploadResult | null>(null);
  const [evError, setEvError] = useState<string | null>(null);
  const [evDragOver, setEvDragOver] = useState(false);
  const evFileRef = useRef<HTMLInputElement>(null);

  // QMO out_lanes upload state (staging Resource Status table)
  const [qmoStatus, setQmoStatus] = useState<Status>("idle");
  const [qmoResult, setQmoResult] = useState<QmoLanesUploadResult | null>(null);
  const [qmoError, setQmoError] = useState<string | null>(null);
  const [qmoDragOver, setQmoDragOver] = useState(false);
  const qmoFileRef = useRef<HTMLInputElement>(null);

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
      if (isIngestReceipt(res)) {
        setRedirectNote(res.note ?? `Stored as ${res.dataset} (${res.rows.toLocaleString()} rows)`);
        setStatus("idle");
        setHealth(await checkHealth());
        return;
      }
      setRedirectNote(null);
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

  // ── Actuals handlers (separate second channel) ─────────────────────────
  const handleActualsFile = useCallback(async (file: File) => {
    if (!file.name.match(/\.(xlsx?|csv)$/i)) {
      setActError("Please upload an .xlsx, .xls, or .csv file.");
      return;
    }
    setActStatus("uploading");
    setActError(null);
    setActResult(null);
    try {
      const res = await uploadActuals(file);
      if (isIngestReceipt(res)) {
        setRedirectNote(res.note ?? `Stored as ${res.dataset} (${res.rows.toLocaleString()} rows)`);
        setActStatus("idle");
        setHealth(await checkHealth());
        return;
      }
      setRedirectNote(null);
      setActResult(res);
      setActStatus("success");
      const h = await checkHealth();
      setHealth(h);
    } catch (e: unknown) {
      setActError(String(e));
      setActStatus("error");
    }
  }, []);

  const onActualsDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      setActDragOver(false);
      const file = e.dataTransfer.files?.[0];
      if (file) handleActualsFile(file);
    },
    [handleActualsFile]
  );

  const onActualsFileChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (file) handleActualsFile(file);
    },
    [handleActualsFile]
  );

  // ── Aligned-forecast handlers (third channel) ──────────────────────────
  const handleAlignedFile = useCallback(async (file: File) => {
    if (!file.name.match(/\.(xlsx?|csv)$/i)) {
      setAlError("Please upload an .xlsx, .xls, or .csv file.");
      return;
    }
    setAlStatus("uploading");
    setAlError(null);
    setAlResult(null);
    try {
      const res = await uploadAligned(file);
      if (isIngestReceipt(res)) {
        setRedirectNote(res.note ?? `Stored as ${res.dataset} (${res.rows.toLocaleString()} rows)`);
        setAlStatus("idle");
        setHealth(await checkHealth());
        return;
      }
      setRedirectNote(null);
      setAlResult(res);
      setAlStatus("success");
      const h = await checkHealth();
      setHealth(h);
      const s = await fetchPortSummaries();
      setPorts(s);
    } catch (e: unknown) {
      setAlError(String(e));
      setAlStatus("error");
    }
  }, []);

  const onAlignedDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      setAlDragOver(false);
      const file = e.dataTransfer.files?.[0];
      if (file) handleAlignedFile(file);
    },
    [handleAlignedFile]
  );

  const onAlignedFileChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (file) handleAlignedFile(file);
    },
    [handleAlignedFile]
  );

  // ── Events handlers (fourth channel) ───────────────────────────────────
  const handleEventsFile = useCallback(async (file: File) => {
    if (!file.name.match(/\.(xlsx?|csv)$/i)) {
      setEvError("Please upload an .xlsx, .xls, or .csv file.");
      return;
    }
    setEvStatus("uploading");
    setEvError(null);
    setEvResult(null);
    try {
      const res = await uploadEvents(file);
      if (isIngestReceipt(res)) {
        setRedirectNote(res.note ?? `Stored as ${res.dataset} (${res.rows.toLocaleString()} rows)`);
        setEvStatus("idle");
        setHealth(await checkHealth());
        return;
      }
      setRedirectNote(null);
      setEvResult(res);
      setEvStatus("success");
      const h = await checkHealth();
      setHealth(h);
    } catch (e: unknown) {
      setEvError(String(e));
      setEvStatus("error");
    }
  }, []);

  const onEventsDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      setEvDragOver(false);
      const file = e.dataTransfer.files?.[0];
      if (file) handleEventsFile(file);
    },
    [handleEventsFile]
  );

  const onEventsFileChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (file) handleEventsFile(file);
    },
    [handleEventsFile]
  );

  const handleQmoFile = useCallback(async (file: File) => {
    if (!file.name.match(/\.(xlsx?|csv)$/i)) {
      setQmoError("Please upload the QMO resource plan as .csv, .xlsx, or .xls.");
      return;
    }
    setQmoStatus("uploading");
    setQmoError(null);
    setQmoResult(null);
    try {
      const res = await uploadQmoLanes(file);
      setQmoResult(res);
      setQmoStatus("success");
      const h = await checkHealth();
      setHealth(h);
    } catch (e: unknown) {
      setQmoError(String(e));
      setQmoStatus("error");
    }
  }, []);

  const onQmoDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      setQmoDragOver(false);
      const file = e.dataTransfer.files?.[0];
      if (file) handleQmoFile(file);
    },
    [handleQmoFile]
  );

  const onQmoFileChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (file) handleQmoFile(file);
    },
    [handleQmoFile]
  );

  return (
    <div className="rased-admin">
      <header className="rased-admin-header">
        <div className="rased-admin-header-inner">
          <h1 className="rased-admin-title">
            Rased Admin
            <span className="rased-admin-badge">بوابة الإدارة</span>
          </h1>
          <div className="rased-admin-header-right">
            <span
              className="rased-admin-build"
              title={`Frontend build: ${buildLabel}`}
            >
              build · {buildLabel.slice(0, 19)}
            </span>
            <Link href="/admin/qmo" className="rased-admin-link">
              QMO Manager
            </Link>
            <Link href="/roster" className="rased-admin-link">
              جدول المناوبات / Shift roster
            </Link>
            <Link href="/rased" className="rased-admin-link">
              ← {" "} الخريطة / Map
            </Link>
          </div>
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

        {/* Upload area — any producer file, channel detected from the headers */}
        <AutoUploadSection onDone={async () => { setHealth(await checkHealth()); }} />

        {redirectNote && (
          <div className="rased-admin-alert is-warn">
            <strong>ℹ File stored in its own channel</strong>
            <p>{redirectNote}</p>
          </div>
        )}

        {/* Upload area — Aligned canonical daily forecast (PRIMARY) */}
        <section className="rased-admin-section">
          <h2>1. Upload Aligned Daily Forecast</h2>
          <p className="rased-admin-desc">
            <strong>Canonical source for daily predictions.</strong> Expected columns:
            <code>DATE, PORT_CODE, GROUP, SOURCE, CFE_UPPER, CFE_LOWER, PROD_BEST_FORECAST</code>.
            Provides confidence-interval bands (CFE_UPPER/CFE_LOWER) used to render the uncertainty
            shading on the chart. Preferred over the hourly file for daily values.
            Upload <code>Rasid_Forcasting_All_Final</code> here; the
            <code>final_hourly_forecast_ALIGNED</code> file belongs in step 2.
          </p>

          <div
            className={`rased-admin-dropzone ${alDragOver ? "is-dragover" : ""} ${alStatus === "uploading" ? "is-loading" : ""}`}
            onDragOver={(e) => { e.preventDefault(); setAlDragOver(true); }}
            onDragLeave={() => setAlDragOver(false)}
            onDrop={onAlignedDrop}
            onClick={() => alFileRef.current?.click()}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => { if (e.key === "Enter") alFileRef.current?.click(); }}
          >
            <input
              ref={alFileRef}
              type="file"
              accept=".xlsx,.xls,.csv"
              onChange={onAlignedFileChange}
              className="rased-admin-file-input"
              aria-label="Upload Aligned Forecast file"
            />

            {alStatus === "uploading" ? (
              <div className="rased-admin-spinner" />
            ) : (
              <>
                <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                  <polyline points="17 8 12 3 7 8" />
                  <line x1="12" y1="3" x2="12" y2="15" />
                </svg>
                <span className="rased-admin-drop-label">
                  Drag & drop Aligned Forecast file — or click to browse
                </span>
                <span className="rased-admin-drop-hint">.xlsx / .csv · Rasid_Forcasting_All_Final</span>
              </>
            )}
          </div>

          {alStatus === "success" && alResult && (
            <div className="rased-admin-alert is-success">
              <strong>✓ Aligned forecast uploaded</strong>
              <div className="rased-admin-result-grid">
                <div className="rased-admin-result-item">
                  <span className="rased-admin-result-val">{alResult.rows_parsed.toLocaleString()}</span>
                  <span className="rased-admin-result-lbl">Rows parsed</span>
                </div>
                <div className="rased-admin-result-item">
                  <span className="rased-admin-result-val">{alResult.ports_found}</span>
                  <span className="rased-admin-result-lbl">Ports found</span>
                </div>
                <div className="rased-admin-result-item">
                  <span className="rased-admin-result-val">{alResult.groups_found.join(", ")}</span>
                  <span className="rased-admin-result-lbl">Groups</span>
                </div>
                <div className="rased-admin-result-item">
                  <span className="rased-admin-result-val">{alResult.date_range}</span>
                  <span className="rased-admin-result-lbl">Date range</span>
                </div>
                <div className="rased-admin-result-item">
                  <span className="rased-admin-result-val">{alResult.has_ci ? "Yes" : "No"}</span>
                  <span className="rased-admin-result-lbl">CI bands present</span>
                </div>
              </div>
            </div>
          )}

          {alStatus === "error" && alError && (
            <div className="rased-admin-alert is-error">
              <strong>✗ Aligned upload failed</strong>
              <p>{alError}</p>
            </div>
          )}

          {health?.aligned_loaded && alStatus !== "success" && (
            <div className="rased-admin-alert is-success">
              <strong>✓ Aligned forecast already loaded</strong>
              <p>{health.aligned_rows?.toLocaleString() ?? 0} rows in memory</p>
            </div>
          )}
        </section>

        {/* Upload area — Hourly Predictions */}
        <section className="rased-admin-section">
          <h2>2. Upload Hourly Predictions</h2>
          <p className="rased-admin-desc">
            Hourly breakdown file (columns: <code>PORT_CD, DDATE, HHOUR, GGROUP, FF,
            RATIO, total_PREDICT, PREDICT, TRAN_TYPE_NAME</code>…). Used for the 24-hour
            distribution chart inside each segment. The daily total derived here is
            superseded by the Aligned file when both are uploaded.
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
                <span className="rased-admin-drop-hint">.xlsx / .csv · final_hourly_forecast_ALIGNED</span>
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

        {/* Upload area — Daily Actuals (separate channel) */}
        <section className="rased-admin-section">
          <h2>3. Upload Daily Actuals</h2>
          <p className="rased-admin-desc">
            Upload the daily-actuals file. Two schemas are supported automatically:
            <br />
            <strong>v2 (recommended)</strong>: <code>SERIES, PORT_NAME, PORT_CD, GROUP, SEGMENT,
            ARRIVAL, DEPARTURE, LATITUDE, LONGITUDE, DATE, VOLUME</code>
            (e.g. <code>table_PORT_VOLUME_DAILY_V2_updated.csv</code> or
            <code>table_PORT_VOLUME_HOURLY_V2.csv</code>; hourly rows are summed to daily totals).
            <br />
            <strong>v1 (legacy)</strong>: <code>concat, SERIES_ID, DATE, PORT_CODE, GROUP, Actual</code>.
            <br />
            Blank values are treated as &quot;no actual yet&quot;. Joined to the predictions
            by (port, group, date) to render the Actual line. Only the most recent
            ~30 days are streamed to the chart even if the file spans years.
          </p>

          <div
            className={`rased-admin-dropzone ${actDragOver ? "is-dragover" : ""} ${actStatus === "uploading" ? "is-loading" : ""}`}
            onDragOver={(e) => { e.preventDefault(); setActDragOver(true); }}
            onDragLeave={() => setActDragOver(false)}
            onDrop={onActualsDrop}
            onClick={() => actFileRef.current?.click()}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => { if (e.key === "Enter") actFileRef.current?.click(); }}
          >
            <input
              ref={actFileRef}
              type="file"
              accept=".xlsx,.xls,.csv"
              onChange={onActualsFileChange}
              className="rased-admin-file-input"
              aria-label="Upload Actuals file"
            />

            {actStatus === "uploading" ? (
              <div className="rased-admin-spinner" />
            ) : (
              <>
                <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                  <polyline points="17 8 12 3 7 8" />
                  <line x1="12" y1="3" x2="12" y2="15" />
                </svg>
                <span className="rased-admin-drop-label">
                  Drag & drop Actuals file — or click to browse
                </span>
                <span className="rased-admin-drop-hint">.xlsx / .csv</span>
              </>
            )}
          </div>

          {actStatus === "success" && actResult && (
            <div className="rased-admin-alert is-success">
              <strong>✓ Actuals uploaded</strong>
              <div className="rased-admin-result-grid">
                <div className="rased-admin-result-item">
                  <span className="rased-admin-result-val">{actResult.rows_parsed.toLocaleString()}</span>
                  <span className="rased-admin-result-lbl">Rows parsed</span>
                </div>
                <div className="rased-admin-result-item">
                  <span className="rased-admin-result-val">{actResult.values_present.toLocaleString()}</span>
                  <span className="rased-admin-result-lbl">Actual values present</span>
                </div>
                <div className="rased-admin-result-item">
                  <span className="rased-admin-result-val">{actResult.ports_found}</span>
                  <span className="rased-admin-result-lbl">Ports found</span>
                </div>
                <div className="rased-admin-result-item">
                  <span className="rased-admin-result-val">{actResult.date_range}</span>
                  <span className="rased-admin-result-lbl">Date range</span>
                </div>
              </div>
            </div>
          )}

          {actStatus === "error" && actError && (
            <div className="rased-admin-alert is-error">
              <strong>✗ Actuals upload failed</strong>
              <p>{actError}</p>
            </div>
          )}

          {health?.actuals_loaded && actStatus !== "success" && (
            <div className="rased-admin-alert is-success">
              <strong>✓ Actuals already loaded</strong>
              <p>{health.actuals_rows?.toLocaleString() ?? 0} actual values in memory</p>
            </div>
          )}
        </section>

        {/* Upload area — Events / Holidays (drives "why" explanations) */}
        <section className="rased-admin-section">
          <h2>4. Upload Regional Events &amp; Holidays</h2>
          <p className="rased-admin-desc">
            Upload the regional events / holidays file. Current master columns:
            <code>Date_Start, Date_End, Category, Category_AR, Event_Name,
            Event_Name_AR, Countries, Countries_AR, Notes</code>. Legacy
            <code>Date, Country, Event_Type, Event_Behavior, Event_Name,
            Event_Category_New</code> files are still accepted. Drives the
            &quot;why is there congestion?&quot; explanations on the day-details panel.
          </p>

          <div
            className={`rased-admin-dropzone ${evDragOver ? "is-dragover" : ""} ${evStatus === "uploading" ? "is-loading" : ""}`}
            onDragOver={(e) => { e.preventDefault(); setEvDragOver(true); }}
            onDragLeave={() => setEvDragOver(false)}
            onDrop={onEventsDrop}
            onClick={() => evFileRef.current?.click()}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => { if (e.key === "Enter") evFileRef.current?.click(); }}
          >
            <input
              ref={evFileRef}
              type="file"
              accept=".xlsx,.xls,.csv"
              onChange={onEventsFileChange}
              className="rased-admin-file-input"
              aria-label="Upload Events file"
            />

            {evStatus === "uploading" ? (
              <div className="rased-admin-spinner" />
            ) : (
              <>
                <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                  <polyline points="17 8 12 3 7 8" />
                  <line x1="12" y1="3" x2="12" y2="15" />
                </svg>
                <span className="rased-admin-drop-label">
                  Drag &amp; drop Events file — or click to browse
                </span>
                <span className="rased-admin-drop-hint">.xlsx / .csv · port_volume_forecasting_holiday_dataset_*</span>
              </>
            )}
          </div>

          {evStatus === "success" && evResult && (
            <div className="rased-admin-alert is-success">
              <strong>✓ Events uploaded</strong>
              <div className="rased-admin-result-grid">
                <div className="rased-admin-result-item">
                  <span className="rased-admin-result-val">{evResult.rows_parsed.toLocaleString()}</span>
                  <span className="rased-admin-result-lbl">Rows parsed</span>
                </div>
                <div className="rased-admin-result-item">
                  <span className="rased-admin-result-val">{evResult.countries_found.length}</span>
                  <span className="rased-admin-result-lbl">Countries</span>
                </div>
                <div className="rased-admin-result-item">
                  <span className="rased-admin-result-val">{evResult.countries_found.join(", ")}</span>
                  <span className="rased-admin-result-lbl">Coverage</span>
                </div>
                <div className="rased-admin-result-item">
                  <span className="rased-admin-result-val">{evResult.date_range}</span>
                  <span className="rased-admin-result-lbl">Date range</span>
                </div>
              </div>
            </div>
          )}

          {evStatus === "error" && evError && (
            <div className="rased-admin-alert is-error">
              <strong>✗ Events upload failed</strong>
              <p>{evError}</p>
            </div>
          )}

          {health?.events_loaded && evStatus !== "success" && (
            <div className="rased-admin-alert is-success">
              <strong>✓ Events already loaded</strong>
              <p>{health.events_rows?.toLocaleString() ?? 0} events in memory</p>
            </div>
          )}
        </section>

        {/* Upload area — QMO lanes and staffing recommendations */}
        <section className="rased-admin-section">
          <h2>5. Upload QMO Resource Status</h2>
          <p className="rased-admin-desc">
            Upload the latest QMO resource plan. It will be saved in staging storage and
            reused automatically after container restarts, so you only upload again when
            the resource plan changes.
          </p>

          <div
            className={`rased-admin-dropzone ${qmoDragOver ? "is-dragover" : ""} ${qmoStatus === "uploading" ? "is-loading" : ""}`}
            onDragOver={(e) => { e.preventDefault(); setQmoDragOver(true); }}
            onDragLeave={() => setQmoDragOver(false)}
            onDrop={onQmoDrop}
            onClick={() => qmoFileRef.current?.click()}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => { if (e.key === "Enter") qmoFileRef.current?.click(); }}
          >
            <input
              ref={qmoFileRef}
              type="file"
              accept=".xlsx,.xls,.csv"
              onChange={onQmoFileChange}
              className="rased-admin-file-input"
              aria-label="Upload QMO resource plan"
            />

            {qmoStatus === "uploading" ? (
              <div className="rased-admin-spinner" />
            ) : (
              <>
                <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                  <polyline points="17 8 12 3 7 8" />
                  <line x1="12" y1="3" x2="12" y2="15" />
                </svg>
                <span className="rased-admin-drop-label">
                  Drag &amp; drop QMO resource plan — or click to browse
                </span>
                <span className="rased-admin-drop-hint">
                  Saved for future staging sessions · .csv / .xlsx
                </span>
              </>
            )}
          </div>

          {qmoStatus === "success" && qmoResult && (
            <div className="rased-admin-alert is-success">
              <strong>✓ QMO Resource Status uploaded</strong>
              <div className="rased-admin-result-grid">
                <div className="rased-admin-result-item">
                  <span className="rased-admin-result-val">{qmoResult.rows_parsed.toLocaleString()}</span>
                  <span className="rased-admin-result-lbl">Rows parsed</span>
                </div>
                <div className="rased-admin-result-item">
                  <span className="rased-admin-result-val">{qmoResult.ports_found}</span>
                  <span className="rased-admin-result-lbl">Ports found</span>
                </div>
                <div className="rased-admin-result-item">
                  <span className="rased-admin-result-val">{qmoResult.date_range}</span>
                  <span className="rased-admin-result-lbl">Date range</span>
                </div>
                <div className="rased-admin-result-item">
                  <span className="rased-admin-result-val">Saved</span>
                  <span className="rased-admin-result-lbl">Persistence</span>
                </div>
              </div>
            </div>
          )}

          {qmoStatus === "error" && qmoError && (
            <div className="rased-admin-alert is-error">
              <strong>✕ QMO upload failed</strong>
              <p>{qmoError}</p>
            </div>
          )}

          {health?.qmo_lanes_loaded && qmoStatus !== "success" && (
            <div className="rased-admin-alert is-success">
              <strong>✓ QMO Resource Status already loaded</strong>
              <p>
                {health.qmo_lanes_rows?.toLocaleString() ?? 0} rows · {health.qmo_lanes_date_range ?? "-"} · saved in staging storage
              </p>
            </div>
          )}

          <ResourceUpload />
        </section>

        {/* Diagnostics — data audit + raw dump downloads */}
        <section className="rased-admin-section">
          <h2>6. Diagnostics</h2>
          <p className="rased-admin-desc">
            Verify how the three uploaded files line up: date ranges, port and group
            coverage, and join gaps between predictions and actuals. Download these
            JSON dumps and share them with the data team if anything looks off.
          </p>
          <div className="rased-admin-diag-row">
            <button
              type="button"
              className="rased-admin-diag-btn"
              onClick={async () => {
                try {
                  const data = await fetchDataQuality();
                  downloadJson(`rased-data-quality-${Date.now()}.json`, data);
                  console.log("[rased-admin] data-quality →", data);
                } catch (e) {
                  alert(`Audit failed: ${String(e)}`);
                }
              }}
            >
              ↓ Download data audit (data-quality.json)
            </button>
            <button
              type="button"
              className="rased-admin-diag-btn"
              onClick={async () => {
                try {
                  const data = await fetchDataDump({ source: "all", limit: 5000 });
                  downloadJson(`rased-data-dump-${Date.now()}.json`, data);
                  console.log("[rased-admin] data-dump →", data);
                } catch (e) {
                  alert(`Dump failed: ${String(e)}`);
                }
              }}
            >
              ↓ Download raw data dump (all sources)
            </button>
            <button
              type="button"
              className="rased-admin-diag-link"
              onClick={() => {
                if (typeof window === "undefined") return;
                const url = `${window.location.origin}${basePath}/api/debug/data-quality`;
                window.open(url, "_blank", "noopener,noreferrer");
              }}
            >
              View audit JSON in new tab →
            </button>
          </div>
          <p className="rased-admin-hint">
            <strong>CLI shortcuts</strong> (Windows cmd: use double quotes; macOS/Linux: either works):
            <br />
            <code>curl &quot;http://localhost:3001/api/debug/data-quality&quot;</code>
            <br />
            <code>curl &quot;http://localhost:3001/api/debug/integration-trace?port_cd=31&amp;group=1&quot;</code>
            <br />
            <code>curl &quot;http://localhost:3001/api/debug/dump?source=actuals&amp;port_cd=31&quot;</code>
            <br />
            Pretty-print: pipe to <code>| jq</code> on Linux/macOS, or <code>| python -m json.tool</code> on any OS with Python.
            <br />
            Server logs: <code>docker logs -f rased-backend</code> — every request prints method · path · status · duration.
          </p>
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


const DATASET_LABELS: Record<string, string> = {
  actuals: "الفعلي اليومي / Daily actuals",
  hourly_actuals: "الفعلي بالساعة / Hourly actuals",
  aligned: "التوقعات اليومية / Daily forecast",
  forecast: "التوقعات بالساعة / Hourly forecast",
  anomaly: "الأنوملي والإجراءات / Anomaly actions",
  events: "الأحداث / Events",
};

function AutoUploadSection({ onDone }: { onDone: () => Promise<void> }) {
  const [status, setStatus] = useState<Status>("idle");
  const [result, setResult] = useState<IngestReceipt | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const handleFile = useCallback(async (file: File) => {
    if (!file.name.match(/\.(xlsx?|csv)$/i)) {
      setError("Please upload an .xlsx, .xls, or .csv file.");
      return;
    }
    setStatus("uploading");
    setError(null);
    setResult(null);
    try {
      const res = await uploadAny(file);
      setResult(res);
      setStatus("success");
      await onDone();
    } catch (e: unknown) {
      setError(String(e));
      setStatus("error");
    }
  }, [onDone]);

  return (
    <section className="rased-admin-section">
      <h2>0. Upload Any Producer File (auto-detect)</h2>
      <p className="rased-admin-desc">
        Drop any of the six producer files here; the channel is detected from the headers
        and stored with the same rules as the scheduled task: matching records are updated,
        other history is kept, and the source file is archived. This is the only slot for
        <code> table_PORT_VOLUME_HOURLY_V2</code> (hourly actuals) and
        <code> rasid_anomaly_actions</code> (anomaly actions).
      </p>

      <div
        className={`rased-admin-dropzone ${dragOver ? "is-dragover" : ""} ${status === "uploading" ? "is-loading" : ""}`}
        onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => { e.preventDefault(); setDragOver(false); const f = e.dataTransfer.files?.[0]; if (f) handleFile(f); }}
        onClick={() => fileRef.current?.click()}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => { if (e.key === "Enter") fileRef.current?.click(); }}
      >
        <input
          ref={fileRef}
          type="file"
          accept=".xlsx,.xls,.csv"
          onChange={(e) => { const f = e.target.files?.[0]; if (f) handleFile(f); }}
          className="rased-admin-file-input"
          aria-label="Upload any producer file"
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
            <span className="rased-admin-drop-label">Drag &amp; drop any producer file — or click to browse</span>
            <span className="rased-admin-drop-hint">.xlsx / .csv · daily or hourly actuals, forecasts, anomaly actions, events</span>
          </>
        )}
      </div>

      {status === "success" && result && (
        <div className="rased-admin-alert is-success">
          <strong>✓ Stored in channel: {DATASET_LABELS[result.dataset] ?? result.dataset}</strong>
          <div className="rased-admin-result-grid">
            <div className="rased-admin-result-item">
              <span className="rased-admin-result-val">{result.rows.toLocaleString()}</span>
              <span className="rased-admin-result-lbl">Rows in file</span>
            </div>
            <div className="rased-admin-result-item">
              <span className="rased-admin-result-val">{result.dataset}</span>
              <span className="rased-admin-result-lbl">Dataset</span>
            </div>
          </div>
        </div>
      )}

      {status === "error" && error && (
        <div className="rased-admin-alert is-error">
          <strong>✗ Upload rejected</strong>
          <p>{error}</p>
        </div>
      )}
    </section>
  );
}
