# Rasid Ingestor Runbook

## Start With a Dry Run

```powershell
docker compose --profile ingestor run --rm ingestor python -m rased_ingestor scan --dry-run
```

Dry-run validates files and logs planned actions without uploading to the backend.

## Process Incoming Files

```powershell
docker compose --profile ingestor run --rm ingestor python -m rased_ingestor scan
```

The ingestor runs one scan and exits. It is intentionally not long-running by default.

## Process One File

```powershell
docker compose --profile ingestor run --rm ingestor python -m rased_ingestor process --file /app/incoming/daily.xlsx --type actuals
docker compose --profile ingestor run --rm ingestor python -m rased_ingestor process --file /app/incoming/hourly.xlsx --type hourly
```

## Validate One File

```powershell
docker compose --profile ingestor run --rm ingestor python -m rased_ingestor validate --file /app/incoming/file.xlsx
```

## Backend Diagnostics

```powershell
docker compose --profile ingestor run --rm ingestor python -m rased_ingestor diagnose
```

## Suggested Windows Task Scheduler Timing

- Hourly predictions: every hour after the BI export is expected.
- Daily actuals: once daily after the BI export is expected.
- Aligned forecast: once daily or as needed.
- Events: manual or scheduled only if a local file is dropped.

Example scheduled action:

```powershell
docker compose --profile ingestor run --rm ingestor python -m rased_ingestor scan
```

Run the command from the Rasid repository directory on the authority machine.

## Troubleshooting

- Check `D:/rasid-drop/logs/rased-ingestor.log`.
- Check `D:/rasid-drop/rejected` for failed files and `.failure.json` reports.
- Use dry-run before enabling a schedule.
- Use `diagnose` after a successful upload to confirm backend health and data quality.

## Security Notes

- No real internal dashboard URL is needed by the ingestor.
- No credentials should be committed.
- No external APIs or telemetry are used.
- Rejected files remain local.
- Browser automation is not enabled and should only be considered after explicit approval.
