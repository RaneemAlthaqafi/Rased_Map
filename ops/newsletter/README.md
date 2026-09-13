# Standalone Rased Newsletter Export

This package reuses the approved 1097 x 2031 poster, Thmanyah fonts and real
Rased forecast APIs. It is not a platform deployment or a replacement backend.
The four movements and relevant events are read from the chosen environment.

## First Run On The Windows Deployment Device

Put `rased-newsletter-docker.zip` in `C:\Rased`. No GitHub access is required.
Use PowerShell and Docker Desktop in Linux-container mode:

```powershell
cd C:\Rased
Expand-Archive .\rased-newsletter-docker.zip .\newsletter-export
docker build -t rased-newsletter-export:local .\newsletter-export
if ($LASTEXITCODE -ne 0) { throw 'Newsletter image build failed.' }
powershell -NoProfile -ExecutionPolicy Bypass -File .\newsletter-export\Run-Newsletter.ps1 -PortCd 83 -WeekStart '2026-09-20'
```

The first image build needs Docker Hub and PyPI connectivity. It does not pull,
recreate, restart or update any Rased production/staging service. If PyPI is
blocked, build this same package on an approved connected Docker machine:
`docker save -o rased-newsletter-image.tar rased-newsletter-export:local`, transfer
that tar, then run `docker load -i rased-newsletter-image.tar` on the deployment
device. Do not modify the running production image to install dependencies.

Enter a Rased account permitted to access King Fahd Causeway (port 83).
The password prompt hides input. Credentials are not written to the package,
image, reports, Docker arguments or repository. The only POST is normal login;
forecast and event requests are GETs. The server still records normal login
activity. No production data volumes are mounted and no host ports are exposed.

`http://host.docker.internal:8080` is the Windows host as reached from inside
Docker Desktop; it targets Production, without `/staging`. The public dashboard
link inside the email remains `http://10.200.111.15:8080/rased`. Use `-ApiBase`
to point to a different approved host; never include a token/password in the URL.
The current internal endpoint uses HTTP, so use only the trusted internal network
(HTTPS is preferred when an approved endpoint exists).

## Subsequent Weeks

No rebuild is needed unless the template/exporter changes:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File C:\Rased\newsletter-export\Run-Newsletter.ps1 -PortCd 83
```

The standalone command defaults to **next Sunday**, not today even on a Sunday,
in the Riyadh time zone. On 13 September 2026 this is 20-26 September 2026.
Pass `-WeekStart YYYY-MM-DD` to select a different Sunday. The existing backend
newsletter API's next/current-Sunday behavior is unchanged.

## Outputs And Safeguards

- Outputs go only to `C:\Rased\exports\weekly-newsletters` in a unique run folder.
- PNG, editable SVG, JSON, HTML, TXT, Outlook-compatible EML, plus raw read-only
  API responses in `source-data.json` and their SHA-256 for traceability.
- The EML has X-Unsent: 1 and SMTP CRLF serialization for Outlook Classic draft
  composition. Extract the ZIP, open the EML in Outlook Classic, enter To and
  select an authorized From account, then press Ctrl+S to save in Drafts.
  No default sender or recipient is fabricated. Rased credentials only authorize
  API reads; they do not grant mailbox access. Nothing is sent automatically.
  Arabic MIME text and the inline CID image are retained. The poster itself is
  an image, not editable email text. Outlook GUI behavior must be checked on the
  target Classic version; automated tests verify MIME, not the desktop client.
- No replacement sample data, no rescheduling old dates, no actuals substituted
  for predictions, no changes to the current design or original preview PNG.
- Requires seven daily totals and 24 valid unique hourly predictions per day,
  for all four movements. Missing/invalid data or hourly/daily discrepancies
  stop publication. An `*-incomplete.json` explains source data gaps; no poster
  is produced. Empty events are valid and render the existing empty state.
- This is a set of sequential API reads, not a transactional database snapshot.
  Run outside a forecast-upload window to avoid reading a dataset during update.
- The standalone exporter preserves 1097 x 2031 for up to 12 events. Busier weeks
  extend only the events area, retaining every event, the same width, font sizes,
  charts and layout. For 16 events the PNG and SVG are 1097 x 2171.
  The email embeds the same expanded PNG with automatic height.
- The fixed-size renderer remains available to existing callers by default;
  standalone export opts into expand_events=True. A 12000px safety limit prevents
  unbounded image allocations; no event is silently dropped.

## Development

Source: `backend/app/services/weekly_newsletter.py` (unchanged layout),
`backend/app/services/newsletter_remote.py` (authenticated API reads), and
`ops/newsletter/` (standalone Docker CLI and packaging). The server builder keeps
using `data_store` by default; the standalone CLI injects the remote source.

Generate this self-contained source archive using:
`py -3 -B ops/newsletter/package.py`. It includes only explicitly allowlisted
templates, fonts, images and scripts, never datasets, auth stores or `.env` files.
