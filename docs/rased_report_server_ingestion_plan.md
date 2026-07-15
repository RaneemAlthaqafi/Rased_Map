# Rasid Report Server Ingestion Plan

The production-friendly path is an on-prem file-drop workflow:

```text
Power BI Report Server / BI team scheduled export
  -> internal file share or local drop folder
  -> Dockerized Rasid ingestor
  -> schema validation
  -> existing FastAPI upload endpoints
  -> archive, logs, and rejected-file handling
```

This avoids Power BI Service assumptions. Rasid does not depend on `app.powerbi.com`, Azure app registration, cloud `executeQueries`, external APIs, or browser automation.

## Folder Layout

Host folders:

```text
D:/rasid-drop/incoming
D:/rasid-drop/processing
D:/rasid-drop/archive
D:/rasid-drop/rejected
D:/rasid-drop/logs
```

Container folders:

```text
/app/incoming
/app/processing
/app/archive
/app/rejected
/app/logs
```

## Ingestor Flow

1. Scan `/app/incoming`.
2. Ignore unsupported extensions and temporary Excel files.
3. Wait until file size is stable.
4. Copy the file to `/app/processing`.
5. Detect schema from the actual file header.
6. Validate required columns, dates, groups, hours, and numeric fields.
7. Upload to the existing backend endpoint:
   - actuals: `/api/upload/actuals`
   - hourly: `/api/upload`
   - aligned: `/api/upload/aligned`
   - events: `/api/upload/events`
8. Call `/api/health` and `/api/debug/data-quality` when available.
9. Move successful files to `/app/archive`.
10. Move failed files to `/app/rejected` and write a local failure report.

The source file is not deleted unless archive movement succeeds.

## Integration Options

Best: ask the BI/Report Server owner to create scheduled subscriptions that export daily and hourly datasets to a local/internal file share as CSV or XLSX.

Good: ask the BI owner to create paginated/RDL reports for Daily Actuals, Hourly Predictions, and Aligned Forecast if needed. These can be exported using Report Server rendering formats.

Possible future: add a disabled-by-default Report Server URL export mode if IT provides the execution URL, render format, auth method, permissions, and parameters.

Last resort: host-level browser automation outside Docker. This is not implemented by default because it depends on Windows/SSO/browser sessions, can break with UI changes, can fail on MFA/session timeout, and is harder to secure and monitor.
