# Staging upgrade, backup and rollback: shift roster

This runbook documents an upgrade; it does not authorize a deployment. Production requires separate explicit publication/deployment approval and a reviewed merge commit.

## Changes and compatibility

The branch consolidates forecast data in `volume_forecasts` and adds/migrates Employee lane/total/productivity fields, roster rules, port work/rest/rotation settings, and assignment snapshots. Startup performs migrations, including legacy table conversion and uniqueness enforcement. Unknown employee totals remain unknown. Existing saved calculations must be recalculated/regenerated after upgrading.

The assignment snapshot now stores each REST cell's cycle ordinal so UI and Excel labels remain correct for any configured rest length and across month boundaries. On the first startup that adds this nullable column, existing generated assignment rows are cleared because their authoritative cross-month ordinal cannot be reconstructed from the visible snapshot. Staffing inputs, employees, rules and port settings are not changed; regenerate the affected roster months after the upgrade.

Overlap-v2 adds nullable `required_staff_by_hour` and `roster_version` fields to the assignment snapshot. Existing rows remain compatible and are treated as legacy rosters; regenerate a month with overlap-v2 to populate its hourly forecast snapshot and version marker. Rollback to an older application should use the matching pre-upgrade database backup because older code does not understand these fields.

Admin Employee CSV requires eight named columns; roster CSV requires those plus Work Days and Rest Days. Download the UI template instead of uploading an old six-column file. Admin resource uploads replace mentioned ports; roster imports update only matching included groups. Existing what-if scenario copies are intentionally independent.

## Before starting the new backend

1. Record the current frontend/backend image digests, Git SHA, VERSION, environment configuration and actual persistent-volume location. Do not copy credentials into Git or the PR.
2. Pause application writers/uploads and stop the old backend using the environment's approved operational procedure. Keep the frontend in maintenance while the data backup/upgrade is in progress.
3. Back up the complete persistent data directory to a protected location outside the checkout. Include upload source files and every SQLite database (forecast/QMO, auth and activity). If QMO_SEED_DB_PATH points outside this directory, back up that legacy seed separately too.
4. Use SQLite's backup API for each database rather than copying a live `.sqlite3` file and omitting its WAL. Example for the canonical database, after setting the two explicit paths:

```bash
export RASED_DB_SOURCE=/absolute/runtime/path/rased.sqlite3
export RASED_DB_BACKUP=/protected/backups/pre-rc2/rased.sqlite3
python3 - <<'PY'
import os, sqlite3
from pathlib import Path
source = Path(os.environ['RASED_DB_SOURCE']).resolve()
backup = Path(os.environ['RASED_DB_BACKUP']).resolve()
assert source != backup and source.is_file() and not backup.exists()
backup.parent.mkdir(parents=True, exist_ok=True)
with sqlite3.connect(source.as_uri() + '?mode=ro', uri=True) as src:
    with sqlite3.connect(backup) as dst:
        src.backup(dst)
        assert dst.execute('PRAGMA integrity_check').fetchone()[0] == 'ok'
print('Verified SQLite backup created')
PY
```

Repeat with distinct backup paths for other SQLite databases. Preserve file permissions/ownership. Verify archive checksums and record database/table counts outside Git. Do not include runtime backups in the PR.

## Verify in staging

Start the new backend against a restored copy first; startup migrates it. Confirm integrity, baseline Employee/PortConfig counts and unique keys, then run the documented roster UI/CSV flow. Check role/port access, forecast/QMO agreement for identical filters, totals and coverage warnings, persistence after restart, Arabic Excel, and scope of replacement uploads. Complete missing workforce totals with approved values, not arbitrary defaults. Capture acceptance evidence for the exact release SHA before reopening writes.

The example script tests SQLite backup on an isolated copy and never upgrades the original user database. It is not a substitute for an environment-specific restore rehearsal.

## Rollback

1. Pause writes and stop the new backend. Record the failed SHA and preserve a separate backup of the migrated database for diagnosis or reconciliation.
2. Restore **the matching pre-upgrade data backup and previous frontend/backend image digests together**. Do not attempt ad-hoc DROP COLUMN operations or assume the old application supports newly migrated tables.
3. Restore files to the original volume paths with the original permissions. Remove stale WAL/SHM files only while all database users are stopped and only as part of replacing that database with its verified backup.
4. Check `PRAGMA integrity_check`, expected table counts, login, port access, and previous forecast/QMO behavior before reopening writes.
5. Restoring the pre-upgrade backup discards writes made after it. If writes were reopened, reconcile those changes explicitly before rollback; do not silently overwrite them. Retain both backups.

A rollback to the old schema may not retain new roster assignments/settings. Prefer a maintenance window where no new production writes are accepted until validation completes.

## Recorded isolated rehearsal

A database created using the actual `origin/staging` models was backed up with SQLite backup, migrated twice with current startup migrations, and restored. Integrity checks passed; the original schema and values were restored and readable through the old ORM. Evidence: [migration-rehearsal.json](verification/migration-rehearsal.json). This uses synthetic data and does not replace the deployment environment's full-volume rehearsal.
