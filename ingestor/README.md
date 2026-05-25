# Rasid Local File-Drop Ingestor

This service imports CSV/XLSX files that the internal BI or Power BI Report Server team exports into a local/internal drop folder. It does not use Power BI cloud APIs, external storage, browser scraping, telemetry, or third-party automation services.

## Commands

```powershell
python -m rased_ingestor scan --dry-run
python -m rased_ingestor scan
python -m rased_ingestor process --file /app/incoming/daily.xlsx --type actuals --dry-run
python -m rased_ingestor process --file /app/incoming/hourly.xlsx --type hourly
python -m rased_ingestor validate --file /app/incoming/file.xlsx
python -m rased_ingestor diagnose
```

Default Docker behavior is one scan and exit. Use Windows Task Scheduler to run it after the BI export lands.

## Docker Compose

```powershell
docker compose --profile ingestor run --rm ingestor python -m rased_ingestor scan
```

The service expects these container paths:

- `/app/incoming`
- `/app/processing`
- `/app/archive`
- `/app/rejected`
- `/app/logs`

The compose profile maps them to `D:/rasid-drop/...` by default.
