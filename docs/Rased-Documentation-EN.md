<style>
  @page { size: A4; margin: 22mm 18mm; }
  body, html {
    font-family: "Inter", "Segoe UI", Arial, sans-serif;
    direction: ltr; text-align: left;
    color: #0d1b2a; line-height: 1.7;
    background: #ffffff;
  }
  h1, h2, h3, h4 { color: #04252a; font-weight: 700; }
  h1 {
    font-size: 28pt; margin: 0 0 6pt;
    border-bottom: 3px solid #007C8A; padding-bottom: 8pt;
  }
  h2 {
    font-size: 17pt; margin: 22pt 0 8pt;
    color: #007C8A;
    border-left: 4px solid #007C8A; padding-left: 10pt;
  }
  h3 { font-size: 13pt; margin: 14pt 0 4pt; color: #045a66; }
  p, li { font-size: 11pt; }
  ul, ol { padding-left: 22pt; }
  li { margin-bottom: 4pt; }
  strong { color: #04252a; }
  .cover {
    text-align: center; padding: 20pt 0 26pt;
    border-bottom: 2px solid #007C8A;
    margin-bottom: 18pt;
  }
  .cover .eyebrow {
    font-size: 10pt; color: #5a7090; letter-spacing: 4pt;
    text-transform: uppercase;
  }
  .cover h1 { border: 0; font-size: 34pt; margin: 6pt 0; }
  .cover .sub { font-size: 12pt; color: #334868; }
  .meta {
    background: #f0f7f8;
    border: 1px solid #c2dee1;
    border-radius: 8px;
    padding: 10pt 14pt;
    margin: 14pt 0;
    font-size: 10.5pt;
    color: #04252a;
  }
  .meta strong { color: #007C8A; }
  table {
    width: 100%; border-collapse: collapse; margin: 8pt 0 12pt;
    font-size: 10.5pt;
  }
  th, td {
    border: 1px solid #c2dee1; padding: 6pt 9pt; text-align: left;
  }
  th { background: #007C8A; color: #ffffff; font-weight: 600; }
  tr:nth-child(even) td { background: #f7fbfb; }
  .pill {
    display: inline-block; background: #007C8A; color: #fff;
    padding: 2pt 9pt; border-radius: 12pt; font-size: 9.5pt;
    margin-right: 4pt;
  }
  .callout {
    background: #f0f7f8;
    border-left: 4px solid #007C8A;
    padding: 10pt 14pt; margin: 10pt 0;
    border-radius: 4pt;
    font-size: 11pt;
  }
  figure {
    display: block;
    margin: 10pt auto;
    text-align: center;
    page-break-inside: avoid;
    max-width: 100%;
  }
  figure img {
    display: block;
    max-width: 90%;
    max-height: 380pt;
    width: auto; height: auto;
    margin: 0 auto;
    border: 1px solid #c2dee1;
    border-radius: 6pt;
    box-shadow: 0 2px 6px rgba(0,0,0,0.06);
    object-fit: contain;
  }
  figcaption {
    font-size: 9pt; color: #5a7090; margin-top: 4pt; font-style: italic;
  }
  hr { border: 0; border-top: 1px solid #c2dee1; margin: 18pt 0; }
  code {
    background: #f0f7f8; padding: 1pt 5pt; border-radius: 3pt;
    font-family: ui-monospace, "Cascadia Code", Consolas, monospace;
    font-size: 9.5pt; color: #045a66;
  }
  pre {
    background: #04252a;
    color: #d8eef0;
    border-radius: 8pt;
    padding: 12pt 14pt;
    margin: 10pt 0 14pt;
    overflow-x: auto;
    direction: ltr; text-align: left;
    line-height: 1.5;
    box-shadow: 0 2px 6px rgba(0,0,0,0.06);
    page-break-inside: avoid;
  }
  pre code {
    background: transparent;
    padding: 0;
    color: inherit;
    font-size: 9.5pt;
    font-family: ui-monospace, "Cascadia Code", Consolas, monospace;
    white-space: pre;
    direction: ltr;
  }
  .tag-warm { color: #F08C3A; font-weight: 700; }
  .tag-cool { color: #5DADE2; font-weight: 700; }
  .tag-gold { color: #d39812; font-weight: 700; }
  .tag-mint { color: #31a76a; font-weight: 700; }

  /* ── Journey step cards ─────────────────────────────────────────── */
  .journey { display: flex; flex-direction: column; gap: 0; margin: 14pt 0; }
  .journey-step {
    display: flex; gap: 12pt; align-items: stretch;
    padding: 11pt 13pt;
    background: #f7fbfb;
    border: 1px solid #c2dee1;
    border-radius: 8pt;
    page-break-inside: avoid;
  }
  .journey-step.is-primary {
    background: linear-gradient(180deg, #007C8A 0%, #045a66 100%);
    border-color: #007C8A;
  }
  .journey-step.is-primary .journey-title { color: #ffffff; }
  .journey-step.is-primary .journey-desc { color: #d8eef0; }
  .journey-step.is-admin {
    background: #04252a;
    border-color: #04252a;
  }
  .journey-step.is-admin .journey-title { color: #ffffff; }
  .journey-step.is-admin .journey-desc { color: #b0c8cc; }
  .journey-num {
    width: 30pt; height: 30pt;
    border-radius: 50%;
    background: #ffffff;
    color: #007C8A;
    font-weight: 800; font-size: 13pt;
    display: flex; align-items: center; justify-content: center;
    border: 2px solid #007C8A;
    flex-shrink: 0;
  }
  .journey-step.is-primary .journey-num,
  .journey-step.is-admin .journey-num {
    background: #ffffff; color: #007C8A; border-color: #ffffff;
  }
  .journey-icon {
    width: 36pt; height: 36pt;
    border-radius: 8pt;
    background: rgba(0,124,138,0.08);
    color: #007C8A;
    display: flex; align-items: center; justify-content: center;
    flex-shrink: 0;
  }
  .journey-step.is-primary .journey-icon,
  .journey-step.is-admin .journey-icon {
    background: rgba(255,255,255,0.14); color: #ffffff;
  }
  .journey-body { flex: 1; min-width: 0; }
  .journey-title { font-size: 11.5pt; font-weight: 700; color: #04252a; margin: 0 0 3pt; }
  .journey-desc { font-size: 10.5pt; color: #334868; line-height: 1.55; margin: 0; }
  .journey-connector {
    align-self: center;
    width: 2px; height: 14pt;
    background: #c2dee1;
    margin: 0 auto;
  }
  .journey-branches {
    display: flex; flex-wrap: wrap; gap: 10pt;
    align-items: stretch;
    margin: 0;
  }
  .journey-branch {
    flex: 0 0 calc(50% - 5pt);
    box-sizing: border-box;
    background: #ffffff;
    border: 1px solid #c2dee1;
    border-radius: 8pt;
    padding: 9pt 11pt;
    page-break-inside: avoid;
  }
  .journey-branch-title {
    font-size: 10.5pt; font-weight: 700; color: #04252a;
    display: flex; align-items: center; gap: 6pt;
    margin: 0 0 3pt;
  }
  .journey-branch-title::before {
    content: ""; display: inline-block;
    width: 8pt; height: 8pt; border-radius: 50%;
    background: #007C8A;
  }
  .journey-branch-desc { font-size: 10pt; color: #5a7090; line-height: 1.5; margin: 0; }

  /* ── Architecture diagram (HTML version) ────────────────────────── */
  .arch {
    margin: 10pt auto;
    max-width: 380pt;
    background: #f7fbfb;
    border: 1px solid #c2dee1;
    border-radius: 10pt;
    padding: 10pt 12pt;
    page-break-inside: avoid;
  }
  .arch-tier {
    background: #ffffff;
    border: 1.5px solid #007C8A;
    border-radius: 8pt;
    padding: 7pt 10pt;
    text-align: center;
    page-break-inside: avoid;
  }
  .arch-tier.is-primary {
    background: linear-gradient(180deg, #007C8A 0%, #045a66 100%);
    color: #ffffff;
    border-color: #007C8A;
  }
  .arch-tier.is-storage {
    background: #f0f7f8;
    border-style: dashed;
  }
  .arch-tier-title { font-weight: 700; font-size: 10.5pt; margin: 0 0 2pt; color: inherit; }
  .arch-tier-meta { font-size: 8.5pt; color: #5a7090; margin: 0; line-height: 1.45; }
  .arch-tier.is-primary .arch-tier-meta { color: #d8eef0; }
  .arch-port {
    display: inline-block;
    background: #ffffff; color: #007C8A;
    padding: 1pt 7pt; border-radius: 999px;
    font-size: 8pt; font-weight: 700;
    margin-top: 4pt;
    font-family: ui-monospace, Consolas, monospace;
  }
  .arch-arrow {
    text-align: center;
    margin: 3pt 0 0;
    color: #007C8A;
    font-size: 10pt;
    line-height: 1;
  }
  .arch-arrow-label {
    font-size: 8pt; color: #5a7090;
    margin: 0 0 3pt;
    text-align: center;
    font-style: italic;
  }
  .arch-host {
    background: rgba(0,124,138,0.04);
    border: 1.5px dashed #007C8A;
    border-radius: 10pt;
    padding: 10pt 12pt;
    margin: 0;
  }
  .arch-host-label {
    font-size: 9.5pt; font-weight: 700; color: #007C8A;
    margin: 0 0 8pt;
    text-align: center;
    letter-spacing: 0.5pt;
  }
  .arch-note {
    text-align: center;
    margin: 10pt 0 0;
    font-size: 9.5pt;
    color: #5a7090;
    font-style: italic;
  }

  /* ── Component cards grid ───────────────────────────────────────── */
  .cards { display: flex; flex-wrap: wrap; gap: 10pt; align-items: stretch; margin: 12pt 0; }
  .card {
    flex: 0 0 calc(50% - 5pt);
    box-sizing: border-box;
    background: #ffffff; border: 1px solid #c2dee1; border-radius: 8pt;
    padding: 11pt 13pt; page-break-inside: avoid;
  }
  .card-head { display: flex; align-items: center; gap: 8pt; margin-bottom: 4pt; }
  .card-icon {
    width: 28pt; height: 28pt; border-radius: 7pt;
    background: rgba(0,124,138,0.08); color: #007C8A;
    display: flex; align-items: center; justify-content: center;
    flex-shrink: 0;
  }
  .card-title { font-weight: 700; color: #04252a; font-size: 11.5pt; margin: 0; }
  .card-pill {
    display: inline-block; background: #007C8A; color: #fff;
    font-size: 9pt; padding: 1pt 8pt; border-radius: 999px;
    margin-inline-end: 5pt;
  }
  .card-desc { font-size: 10.5pt; color: #334868; line-height: 1.55; margin: 4pt 0 0; }

  /* ── Direction colour palette chips ─────────────────────────────── */
  .palette { display: flex; flex-wrap: wrap; gap: 8pt; align-items: stretch; margin: 10pt 0 14pt; }
  .palette-chip {
    flex: 0 0 calc(25% - 6pt);
    box-sizing: border-box;
    border-radius: 10pt; padding: 10pt 12pt;
    color: #ffffff; text-align: center;
    page-break-inside: avoid;
  }
  .palette-name { font-size: 11pt; font-weight: 800; }
  .palette-hex { font-size: 9pt; opacity: 0.85; font-family: ui-monospace, Consolas, monospace; }
  .palette-arrival   { background: #F08C3A; }
  .palette-departure { background: #5DADE2; }
  .palette-import    { background: #FABB33; color: #4a3500; }
  .palette-export    { background: #4FCC8A; color: #06381e; }

  /* ── File types grid ────────────────────────────────────────────── */
  .files { display: flex; flex-wrap: wrap; gap: 10pt; align-items: stretch; margin: 12pt 0; }
  .file-card {
    flex: 0 0 calc(50% - 5pt);
    box-sizing: border-box;
    background: #f7fbfb; border: 1px dashed #007C8A; border-radius: 8pt;
    padding: 10pt 12pt; page-break-inside: avoid;
  }
  .file-name {
    font-family: ui-monospace, Consolas, monospace;
    font-size: 10pt; font-weight: 700; color: #007C8A;
    margin: 0 0 3pt;
  }
  .file-desc { font-size: 10.5pt; color: #334868; line-height: 1.55; margin: 0; }

  /* ── Cover logo ─────────────────────────────────────────────────── */
  .cover-logo {
    display: block;
    max-width: 220pt;
    height: auto;
    margin: 0 auto 14pt;
  }
</style>

<div class="cover">

<img class="cover-logo" src="assets/zatca-logo.png" alt="Zakat, Tax and Customs Authority" />

# Rased · Border Port Traffic Intelligence

<div class="sub">A platform for monitoring border-port traffic, with actual and predicted views</div>

</div>

<div class="meta">
<strong>Document:</strong> Concise overview of the current Rased build <br>
<strong>Version:</strong> 1.0 - April 2026
</div>

## 1. Overview

Rased is a browser-based platform that monitors traffic at Saudi Arabia's land border ports. The operations team uses it to:

- Track actual and predicted volumes — day by day and hour by hour — for each port and for each of the four traffic classes: Arrival, Departure, Import, and Export.
- Read congestion levels straight off the map and pinpoint ports that need attention.
- Review patterns across timeframes the user picks (Day / Week / Month) or a custom From / To range.
- Connect peak hours to surrounding events (holidays, festivals, seasons) so every spike has a known cause.

Rased ships as a Next.js frontend and a FastAPI backend, packaged into two Docker containers running on a single host. Other team members reach the dashboard from any browser on the local network.

<figure>
  <img src="screenshots/01-overview-dark.png" alt="Rased dashboard overview" />
  <figcaption>Figure 1 — The main interface: port map, KPI bar, timeframe and date filters</figcaption>
</figure>

### Main sections

| Section | Role |
|---|---|
| **Map** | Shows the nine active ports with congestion intensity and live activity dots |
| **Top KPI bar** | Average hourly throughput, today's predicted passengers and cargo, congested-port count |
| **Filters** | Timeframe (Day / Week / Month), date range, congestion-level filter |
| **Operational panel** | Per-port: actual-vs-predicted curve, hourly distribution, day-level events |
| **Admin portal** | At `/admin` — file uploads, data-quality reports, audit downloads |

---

## 2. Current System Architecture

Rased runs as two Docker containers on a single host. End-user devices only need a browser; only one network port (`8080`) is exposed externally. API requests from the browser pass through the frontend, which proxies them internally to the backend — no second port to open, no per-device CORS to configure.

<div class="arch">

  <div class="arch-tier">
    <p class="arch-tier-title">User devices · Browsers</p>
    <p class="arch-tier-meta">All on the same internal network</p>
  </div>

  <div class="arch-arrow">▼</div>
  <div class="arch-arrow-label">HTTP on port 8080</div>


</div>

### Components

<div class="cards">
<div class="card">
<div class="card-head">
  <div class="card-icon"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="14" rx="2"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/></svg></div>
  <h4 class="card-title">Frontend · Next.js</h4>
</div>
<p class="card-desc">Renders the <code>/rased</code> dashboard and <code>/admin</code> portal. Rewrites <code>/api/*</code> internally to the backend over the Docker network — no external exposure.</p>
</div>
<div class="card">
<div class="card-head">
  <div class="card-icon"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M5 12h14M5 6h14M5 18h14"/></svg></div>
  <h4 class="card-title">Backend · FastAPI</h4>
</div>
<p class="card-desc">Holds uploaded files in memory. Serves read endpoints (<code>/forecast</code>, <code>/forecast/hourly</code>, <code>/events</code>), upload endpoints (<code>/upload/*</code>), and diagnostic endpoints (<code>/debug/*</code>).</p>
</div>
<div class="card">
<div class="card-head">
  <div class="card-icon"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M3 5v6c0 1.66 4.03 3 9 3s9-1.34 9-3V5"/><path d="M3 11v6c0 1.66 4.03 3 9 3s9-1.34 9-3v-6"/></svg></div>
  <h4 class="card-title">Shared volume · rased-data</h4>
</div>
<p class="card-desc">Persists uploads on the host disk. A file uploaded once is visible to everyone and survives container restarts.</p>
</div>
<div class="card">
<div class="card-head">
  <div class="card-icon"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/></svg></div>
  <h4 class="card-title">Internal Docker network</h4>
</div>
<p class="card-desc">The two containers reach each other by service name (<code>backend</code>), so no extra ports need to be published outside.</p>
</div>
</div>

```yaml
# docker-compose.yml — actual structure
services:
  backend:
    image: raneemalan/rased-backend:latest
    ports: ["3001:8000"]
    volumes: [rased-data:/app/data]
  frontend:
    image: raneemalan/rased-frontend:latest
    ports: ["8080:3000"]
    depends_on:
      backend: { condition: service_healthy }
volumes:
  rased-data:
```

---

## 3. User Journey

The journey unfolds in two tracks: the everyday operational flow that any user follows in the browser, and the admin flow that data owners use to upload files and check quality.

### Operational track

<div class="journey">

<div class="journey-step is-primary">
  <div class="journey-num">1</div>
  <div class="journey-icon"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/></svg></div>
  <div class="journey-body">
    <h4 class="journey-title">Open the URL in any browser</h4>
    <p class="journey-desc">Visit the address (e.g. <code>http://10.x.x.x:8080/rased</code>) from any device on the internal network. No download, no install.</p>
  </div>
</div>

<div class="journey-connector"></div>

<div class="journey-step">
  <div class="journey-num">2</div>
  <div class="journey-icon"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 6l9-3 9 3-9 3-9-3z"/><path d="M3 12l9 3 9-3"/><path d="M3 18l9 3 9-3"/></svg></div>
  <div class="journey-body">
    <h4 class="journey-title">The big picture appears at once</h4>
    <p class="journey-desc">The map shows all ports, the KPI bar sits across the top, and the filters wait on the side. Everything is legible from the first glance.</p>
  </div>
</div>

<div class="journey-connector"></div>

<div class="journey-branches">
  <div class="journey-branch">
    <h5 class="journey-branch-title">Adjust the timeframe</h5>
    <p class="journey-branch-desc">Day / Week / Month, or a custom From / To range. The chart re-renders on the spot.</p>
  </div>
  <div class="journey-branch">
    <h5 class="journey-branch-title">Filter by congestion level</h5>
    <p class="journey-branch-desc">Hide low-congestion ports to focus on the ones that need attention.</p>
  </div>
</div>

<div class="journey-connector"></div>

<div class="journey-step">
  <div class="journey-num">3</div>
  <div class="journey-icon"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg></div>
  <div class="journey-body">
    <h4 class="journey-title">Pick a port on the map</h4>
    <p class="journey-desc">Clicking a port marker opens the panel immediately with the port name and region. A loading indicator with neat grey skeleton rows holds the space until the data arrives, then the content slides in.</p>
  </div>
</div>

<div class="journey-connector"></div>

<div class="journey-step">
  <div class="journey-num">4</div>
  <div class="journey-icon"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/></svg></div>
  <div class="journey-body">
    <h4 class="journey-title">Read the curve in the General tab</h4>
    <p class="journey-desc">Two separate charts — Passengers and Cargo. Each has a switch between its two directions (Arrival/Departure, Import/Export). Actual and predicted sit on the same line so any drift between them shows directly.</p>
  </div>
</div>

<div class="journey-connector"></div>

<div class="journey-branches">
  <div class="journey-branch">
    <h5 class="journey-branch-title">Four direction tabs</h5>
    <p class="journey-branch-desc">Arrival · Departure · Import · Export. Each has its own colour, curve, and dedicated 24-hour distribution.</p>
  </div>
  <div class="journey-branch">
    <h5 class="journey-branch-title">Compare with last year</h5>
    <p class="journey-branch-desc">A small chip in the chart legend turns on a grey ghost line of the same calendar day a year ago. Off by default.</p>
  </div>
</div>

<div class="journey-connector"></div>

<div class="journey-step is-primary">
  <div class="journey-num">5</div>
  <div class="journey-icon"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg></div>
  <div class="journey-body">
    <h4 class="journey-title">Day details panel</h4>
    <p class="journey-desc">Click any point on the curve and a glassy panel slides in on the opposite side: actual vs. predicted per direction, confidence bands, the full hourly distribution, and the events tied to that day (when available).</p>
  </div>
</div>

</div>

### Admin track (for data owners)

<div class="journey">

<div class="journey-step is-admin">
  <div class="journey-num">A</div>
  <div class="journey-icon"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg></div>
  <div class="journey-body">
    <h4 class="journey-title">Upload files at <code style="color:#fff;background:rgba(255,255,255,0.1)">/admin</code></h4>
    <p class="journey-desc">Four upload slots: aligned daily forecast, hourly forecast, daily actuals, and regional events. The system auto-detects each file's schema and rejects mis-routed uploads with a clear message.</p>
  </div>
</div>

<div class="journey-connector"></div>

<div class="journey-step is-admin">
  <div class="journey-num">B</div>
  <div class="journey-icon"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 12l2 2 4-4"/><path d="M21 12c0 4.97-4.03 9-9 9s-9-4.03-9-9 4.03-9 9-9c2.5 0 4.76 1.02 6.39 2.66"/></svg></div>
  <div class="journey-body">
    <h4 class="journey-title">Review quality and audit</h4>
    <p class="journey-desc">A one-click JSON download for the audit report. Three diagnostic endpoints: <code style="color:#fff;background:rgba(255,255,255,0.1)">/api/debug/data-quality</code>, <code style="color:#fff;background:rgba(255,255,255,0.1)">/api/debug/dump</code>, <code style="color:#fff;background:rgba(255,255,255,0.1)">/api/debug/integration-trace</code>.</p>
  </div>
</div>

<div class="journey-connector"></div>

<div class="journey-step is-admin">
  <div class="journey-num">C</div>
  <div class="journey-icon"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="9" cy="7" r="4"/><path d="M3 21v-2a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v2"/><path d="M16 11h6m-3-3v6"/></svg></div>
  <div class="journey-body">
    <h4 class="journey-title">One upload reaches everyone</h4>
    <p class="journey-desc">The file lives in the shared volume on the host; no one else needs to upload it on their device. The change is visible everywhere instantly.</p>
  </div>
</div>

</div>

---

## 4. Why this build matters

The value here comes from packing operational reading and data linkage into one place, without burdening the user or leaving the source unclear:

- **The whole picture is visible at first glance**: map, summary stats, filters, and the per-port panel sit in the same surface.
- **Actual and predicted on the same line**: the difference between them shows up directly on the chart, making drift easy to track.
- **Spikes don't go unexplained**: events tied to a date are surfaced, so a number is read with its cause, not by itself.
- **Ingestion is auditable**: the admin portal handles uploads, schema detection, and quality reports for traceable reviews.

---

## 5. Screenshots

<figure>
  <img src="screenshots/02-port-panel.png" alt="Port panel" />
  <figcaption>Figure 2 — Port panel on the General tab: separate Passengers and Cargo charts, each with an Arrival/Departure or Import/Export toggle and its own direction colour</figcaption>
</figure>

<figure>
  <img src="screenshots/03-day-details.png" alt="Day details panel" />
  <figcaption>Figure 3 — Day details panel: opens with a click on a chart point, shows actual vs. predicted per direction, the hourly distribution, and any related events</figcaption>
</figure>

<figure>
  <img src="screenshots/04-hourly.png" alt="Hourly distribution" />
  <figcaption>Figure 4 — 24-hour curve for a specific port and group, with the peak hour marked in 12-hour AM/PM format</figcaption>
</figure>

<figure>
  <img src="screenshots/05-no-data-overlay.png" alt="No data overlay" />
  <figcaption>Figure 5 — Ports without forecast data: a transparent overlay with X icons and the message "Insufficient data available for this port" leaves no room for confusion</figcaption>
</figure>

<figure>
  <img src="screenshots/06-admin-uploads.png" alt="Admin portal" />
  <figcaption>Figure 6 — Admin portal: four upload slots with auto-schema detection and a clean rejection for files dropped in the wrong slot</figcaption>
</figure>

<figure>
  <img src="screenshots/07-events-day.png" alt="Events linkage" />
  <figcaption>Figure 7 — "Likely drivers of congestion" inside the day details panel: each event is classified (Major / Event / Minor) with its country</figcaption>
</figure>

---

## 6. Adjustments after launch

Highlights of what was added or changed in the current build:

### 6.1 Data handling

The platform ingests four distinct source files, recognising each one from its schema without any manual configuration:

<div class="files">
<div class="file-card">
  <p class="file-name">aligned_forecast.xlsx</p>
  <p class="file-desc">Aligned daily forecast: date × port × group, with upper and lower confidence bands.</p>
</div>
<div class="file-card">
  <p class="file-name">traffic_data.xlsx</p>
  <p class="file-desc">Hourly forecast: a 24-hour reading per day, collapsed to daily totals when needed for charts.</p>
</div>
<div class="file-card">
  <p class="file-name">actuals.csv</p>
  <p class="file-desc">Daily actual movement, joined to the forecast on the same composite key.</p>
</div>
<div class="file-card">
  <p class="file-name">events.xlsx</p>
  <p class="file-desc">Regional events with severity levels (Major / Event / Minor).</p>
</div>
</div>

- Detects each file's schema on upload; rejects mis-routed files with a clear message.
- Date parser accepts multiple formats (`5-Apr-26`, `4/5/2026`, `ISO`) without manual configuration.
- Hourly data is collapsed to a daily representation when needed for charts and summaries.
- Missing or malformed values are cleaned before they reach the analysis path.

### 6.2 Source integration and quality checks

- Three-way join across actuals, predictions, and CI bands on a composite key: `port × group × date`.
- `/api/debug/data-quality` surfaces source consistency and any gaps in dates, ports, or groups.
- The admin portal exposes a one-click JSON download of the audit report.

### 6.3 User experience

- Each direction has its own colour, applied consistently everywhere it appears — chart, cards, and tab strip — so the reader recognises the direction by its colour before reading its name.

<div class="palette">
  <div class="palette-chip palette-arrival">
    <div class="palette-name">Arrival</div>
    <div class="palette-hex">#F08C3A</div>
  </div>
  <div class="palette-chip palette-departure">
    <div class="palette-name">Departure</div>
    <div class="palette-hex">#5DADE2</div>
  </div>
  <div class="palette-chip palette-import">
    <div class="palette-name">Import</div>
    <div class="palette-hex">#FABB33</div>
  </div>
  <div class="palette-chip palette-export">
    <div class="palette-name">Export</div>
    <div class="palette-hex">#4FCC8A</div>
  </div>
</div>
- A single chart unites actual and predicted in the same context, so the difference between them shows clearly.
- The day-details panel opens on the side opposite the operational panel.
- For ports without enough data, an X icon and a clear message remove ambiguity.
- Hourly distribution uses the familiar 12-hour AM/PM format in axes and peak markers.

- **Smooth port-switching**: clicking a new port opens the panel immediately with its name and region; a loading indicator with neat grey skeleton rows fills the content area, then the content takes its place when the data is ready — so the user never sees an empty space during the switch.
- **Optional last-year comparison**: a small "Last year" toggle on the edge of the chart, when clicked, draws a faint grey line behind the current two lines showing the same day a year ago, so the pattern can be compared with its peer. The line is hidden by default to keep the chart easy to read.

### 6.4 Deployment and access

- One port for everyone: backend requests pass through the frontend port (`8080`), which the frontend proxies internally.
- Reduced cache impact on UI pages so updates reach users across different devices.
- Uploaded data files live in a shared Docker volume, so what one of us uploads is visible to everyone.

### 6.5 Performance and stability

- Narrowing the data before processing, especially for actuals and forecast data, to reduce response time.
- A small client-side cache that limits duplicate hourly-distribution requests within the same window.
- A detailed request log prints method, path, status, and duration for every request to the container's stdout.
- Three diagnostic endpoints stay available: 
 - `/api/debug/data-quality` 
 - `/api/debug/dump` 
 - `/api/debug/integration-trace`

---

## 7. Closing


<div class="callout">
This work rests on a clear principle: that what appears on the screen is traceable to uploaded and reviewed files, and that tracking discrepancies is possible from within the system itself. With that, Rased becomes a clearer tool for the operations team, and easier on the technical team for review and correction.
</div>

<hr />

<div style="text-align:center; font-size:9.5pt; color:#5a7090; margin-top:20pt;">
Restricted · Rased · 2026
</div>
