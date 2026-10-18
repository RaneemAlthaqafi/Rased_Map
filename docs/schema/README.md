# Rased platform data contract 1.0.0

Status: upload retention policy approved by the user on 2026-09-21. The complete
platform contract is a review baseline, not a claim that both environments have
one deployed schema. Production and Staging differ. The requester accepted all six
producer column contracts from the supplied samples on 2026-09-21.

## Change control

- `platform-contract-v1.0.0.json` records ORM fields/constraints, SQL DDL, upload aliases,
  normalized identities, API models and routes extracted from source without runtime data.
- `test_schema_contract.py` fails on drift in these definitions. Deliberately changing
  both source and snapshot still requires human review; a test is not an access control.
- Breaking identity, unit, nullability or relationship changes require a major contract
  version, explicit migration/backfill and restore rehearsal. Additive optional changes
  require a minor version; documentation-only corrections require a patch version.
- Require backend and data-owner approval, branch protection and required CI checks in
  repository settings. These GitHub protections have not been configured by this change.
- Do not rename columns or add speculative foreign keys in Production to match a drawing.

## Approved ingestion semantics

Incremental upsert after parsing: incoming canonical rows replace matching rows in a
single SQLite transaction; absent keys remain. Zero is data, not missing. Missing optional
columns on an updated row become NULL rather than retaining stale confidence intervals.
Identical canonical rows are a no-op; importing the same file still records an import
attempt but does not duplicate current rows or revisions. Differing rows with the same
canonical key in one parsed batch are rejected. Existing parser aggregation of raw detail
rows is unchanged (including hourly actuals aggregated into daily actuals).

Normalized keys:
- Hourly forecasts: PORT_CD, GROUP, DATE_STR, HOUR.
- Daily actuals and aligned daily forecasts: PORT_CD, GROUP, DATE_STR.
- Expanded events: DATE_STR, COUNTRY, EVENT_NAME. The events file is a snapshot of the complete
  current list: event-days absent from an upload are removed and archived as `_removed` revisions,
  so deleting or renaming an event in the file takes effect on the next upload.

Source files are archived by SHA-256; previous normalized records are stored in
dataset_revisions linked to dataset_imports. Archives are not a disaster-recovery backup.
Archive retention/deletion requires a separately approved policy. No scheduler deletes
or moves the producer's UNC files. Existing pre-upgrade files must be included in backup.
Files from before this feature that were already overwritten cannot be reconstructed.

## Deployment and scope

Implemented on the isolated Staging-based feature branch; not deployed to shared Staging
or Production. Four existing traffic/events loaders use incremental persistence.
QMO capacity/staffing replacement semantics and scenario snapshots remain unchanged.
Production needs a separately reviewed durable-history migration; do not merge all Staging
features into Production merely to obtain this behavior.

Before deployment pause uploads, back up the whole data volume using SQLite backup while
connections are active (or stop all writers and copy the complete files including WAL),
record image digests, and rehearse migration against a copy. Duplicate legacy keys fail
closed and require review. Test overlap, restart, rollback, concurrent uploads and UI date
ranges; then restore old images and matching backup together if rolling back.

Latest-file publication and the SQLite commit are not one filesystem/database transaction:
if updating the convenience source filename fails after commit, the canonical DB may already
contain the upload. Inspect the import ledger before retrying; a retry is data-idempotent.

## Scheduler agreement (not activated)

Asia/Riyadh: daily actual files 10:00 daily; weekly forecast/anomaly files Tuesday 20:00;
events day 1 of every month 10:00. File arrival is not guaranteed at the trigger time;
stage a stable local copy and retry late arrivals with bounded backoff and a run ledger.
Never upload a file selected by its name alone. Confirm headers and the production endpoint.
Six producer files were inspected on 2026-09-21; see `producer-sample-audit.json`
and Word Appendix D. Daily predictions map to `/api/upload/aligned`; the file named
`final_hourly_forecast_ALIGNED` instead maps to the hourly `/api/upload` channel.
Dedicated hourly-actual and anomaly persistence/APIs are implemented; incompatible
upload channels reject these files. Samples establish the column contract, not full
file completeness. Runtime validation checks keys and values. CP1256 is supported.
The new Windows runner lives under `backend/automation`; no Selenium is used.
See its README for one-time installation, schedules, credentials, receipts and recovery.
Monthly event filename patterns must allow changing timestamp suffixes.

## Regenerate evidence

`py -3 scripts/schema_inventory.py`

`py -3 scripts/build_schema_document.py`

`py -3 -m pytest backend/tests/test_schema_contract.py backend/tests/test_dataset_history.py`
