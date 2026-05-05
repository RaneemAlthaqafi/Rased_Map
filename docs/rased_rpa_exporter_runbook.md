# Rasid RPA Exporter Runbook

This is the emergency browser-automation path for an internal Report Server or dashboard page. It is intentionally isolated from the main app and requires local `.env` values on the authority machine.

Do not commit real dashboard URLs, usernames, passwords, cookies, screenshots, or exported files.

## First-Time Test

Create the local drop folders:

```powershell
New-Item -ItemType Directory -Force D:\rasid-drop\incoming,D:\rasid-drop\processing,D:\rasid-drop\archive,D:\rasid-drop\rejected,D:\rasid-drop\logs
```

Create `.env.rpa` next to `docker-compose.yml`:

```text
RPA_DASHBOARD_URL=<INTERNAL_REPORT_SERVER_OR_DASHBOARD_URL>
RPA_LOGIN_WAIT_SECONDS=300
RPA_DOWNLOAD_WAIT_SECONDS=120
RPA_KEEP_BROWSER_OPEN=1
```

Start the browser container:

```powershell
docker compose --profile rpa up -d rpa-browser
```

Open noVNC:

```text
http://localhost:7900
```

Password:

```text
secret
```

Run the exporter:

```powershell
docker compose --profile rpa run --rm rpa-exporter
```

During the login wait, use noVNC to sign in and export/download the required files. Downloads land in:

```text
D:\rasid-drop\incoming
```

Then run the ingestor:

```powershell
docker compose --profile ingestor run --rm ingestor python -m rased_ingestor scan
```

## Selector Automation

After you know the exact dashboard buttons, put selector steps in `.env.rpa` using `RPA_JOBS_JSON`. Keep it local only.

Supported step actions:

- `click`
- `type`
- `sleep`
- `manual_wait`
- `coordinate_click`
- `keys`
- `screenshot`

Supported locator types:

- `css`
- `xpath`
- `id`
- `name`
- `text`

Example:

```text
RPA_JOBS_JSON=[{"name":"hourly","url":"<INTERNAL_REPORT_URL>","steps":[{"by":"text","value":"Export","action":"click"},{"action":"sleep","seconds":2},{"by":"text","value":"CSV","action":"click"}]}]
```

For Power BI Report Server canvases, DOM selectors may not see the visual
toolbar. Use noVNC once, take screenshots, then automate with coordinates:

```text
RPA_JOBS_JSON=[{"name":"open-report","url":"<INTERNAL_REPORT_URL>","steps":[{"action":"screenshot","path":"/app/incoming/report-open.png"},{"action":"coordinate_click","x":24,"y":55},{"action":"sleep","seconds":2},{"action":"screenshot","path":"/app/incoming/file-menu.png"}]}]
```

Coordinate clicks are relative to the browser page viewport inside Selenium,
not the Windows desktop chrome. Keep `RPA_WINDOW_WIDTH=1920` and
`RPA_WINDOW_HEIGHT=1080` stable when recording coordinates.

## Scheduling

Once downloads work:

```powershell
docker compose --profile rpa run --rm rpa-exporter
docker compose --profile ingestor run --rm ingestor python -m rased_ingestor scan
```

Put those two commands in Windows Task Scheduler after the expected BI refresh time.
