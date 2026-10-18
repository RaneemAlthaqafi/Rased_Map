# Unattended producer-file synchronization

Windows Task Scheduler + existing authenticated backend APIs. No browser, Selenium,
GitHub checkout, Python installation or new admin page is required on the deployment host.

## Installation

Upgrade BOTH backends to versions advertising `rased-scheduled-ingestion-v1` first.
Back up deployment configuration and stopped application data volumes before upgrading.
Production uses its own `traffic-history.sqlite3`, without importing Staging QMO changes.
Staging uses its existing `rased.sqlite3`. First startup imports legacy files if a durable
dataset is absent; later restarts prefer SQLite. Do not discard old volumes or raw files.

Extract this automation directory from the released backend image (`/app/automation`)
with `docker create` + `docker cp`; no ZIP transfer or Git checkout is needed.
`Update-RasedSync.ps1` upgrades both environments from the gateway Compose file: pass
`-Compose` and `-EnvFile` (defaults to `.env.gateway`/`.env` beside the Compose file) so
volumes and ports resolve exactly as the running deployment. It refuses to run while a
`Rased Deploy*` registry poller is enabled, validates every override before stopping a
container, joins each backend to the edge network (the edge proxies `/api/ingestion*`
directly to `rased-<env>-backend`), and proves the route returns 401 before installing.
Run elevated PowerShell under the Windows account with access to the UNC share:

```powershell
& 'C:\Rased\automation\Install-RasedSync.ps1'
```

One-time setup prompts for each environment's Rased admin login and the current Windows
account password (not PIN). DPAPI binds the encrypted application credentials to that
Windows user/device. The directory ACL excludes other ordinary users. Windows stores
the task logon password to allow network access while logged off; S4U is not suitable.
Use a dedicated service account if permitted by organizational policy. Do not commit
config credentials, receipts, logs, source data or tokens. Follow enterprise signing policy.
Rotating passwords requires rerunning installation. Do not reuse a copied DPAPI credential
file on another computer/user.

Preflight refuses old backends and unauthorized credentials. Setup does not create or
elevate Rased users. No task is registered until both environments pass the API check.

## Schedule and behavior

- Daily 10:00 Riyadh: actuals and hourly actuals.
- Tuesday 20:00 Riyadh: daily forecast, hourly forecast and anomaly diagnostics.
- First day of month 10:00 Riyadh: events.
- The task runs once per day at 11:00 Riyadh (`-RunAt`) and once on Tuesday at 21:00
  (`-WeeklyRunAt`), after each publication window; per-dataset `due` times in config.json
  and the period gates decide what is due. No writes before 10:00.
  Only when the run exits nonzero (late file, failed environment) does Task Scheduler
  re-run it, hourly, at most 3 times (`-RetryCount`, `-RetryIntervalHours`). A dataset
  that is still missing after the retries is picked up by the next day's run.
- Files must be modified no earlier than the start of the previous period (so a file
  published the night before 10:00 is accepted) and remain unchanged for at least two
  minutes. Unchanged files are not re-imported. Producers must close files/atomically publish completed exports.
  SAMPL[E]/MINI files are excluded; source files are never moved, renamed or deleted.
- A read-only share lock protects a local snapshot during copying; multipart streaming
  avoids loading large files into PowerShell memory. Server verifies SHA-256, columns,
  normalized keys and values before committing. Limit: 1 GiB per source.
- A matching record is updated; unrelated old dates/ports/groups stay. Source files and
  prior values are archived on the backend. Same-file retries do not duplicate rows.
- Exception: the events file is the complete current list. Events missing from the
  upload are removed from dashboards and kept in the revision history (`_removed`).
- Each dataset/environment has a durable receipt. No cross-environment or six-file
  atomicity is promised. Failure in one does not suppress work in the other.
- Manual admin uploads (`/api/upload/auto` and the four admin slots) use the same channel
  logic: the channel is detected from the headers, matching records are updated, other
  history is kept and the source is archived. A file dropped in the wrong slot is stored in
  its own channel instead of being rejected, so manual and scheduled uploads never conflict.
- Imported data updates existing map/forecast/KPI/events sources. Updated frontend
  consumers refetch on data_version changes within about one minute when visible.
  Hourly actuals/anomalies have scoped read APIs; no new visualization is invented.
  QMO calculations are invalidated, not silently recomputed with changed assumptions.

## Observe, pause, recover

```powershell
Get-ScheduledTaskInfo -TaskName 'Rased-Data-Sync'
Get-Content 'C:\Rased\automation\sync-*.jsonl' -Tail 20
Start-ScheduledTask -TaskName 'Rased-Data-Sync'
Disable-ScheduledTask -TaskName 'Rased-Data-Sync'
```

CheckOnly tests authentication/protocol without writing application data:
`& .\Invoke-RasedSync.ps1 -CheckOnly`

Exit 0 = no failure in attempted work, not proof that every dataset was uploaded today.
Logs report success/failure per dataset; stale/missing files and authentication failures
return nonzero. Task service and Docker must be running; the deployment PC must remain
powered on. Organizational monitoring should alert on task failure/log failures.
No built-in email alerts or backup retention deletion are configured by this change.
Keep logs/history on a monitored disk and approve archival retention separately.

Before rollback disable the task, stop writers and restore matching images, data-volume
backup and configuration. A DB commit and convenience CSV rename are not one transaction;
inspect `/api/ingestion/status` after a late error. Retry is safe for identical input.
