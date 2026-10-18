# Changelog

## 1.1.4 - 2026-10-18
- Events uploads (manual or scheduled) are snapshots: events removed from the file are removed from dashboards and archived in the revision history. Traffic datasets keep merging without deletions.

## 1.1.3 - 2026-10-11
- Scheduled data sync runs once daily at 11:00 Riyadh and on Tuesday at 21:00 (weekly files now publish Tuesday 20:00) instead of every 15 minutes; Task Scheduler re-runs only on failure (hourly, up to 3 times).

## 1.1.2 - 2026-09-29
- Remove the additional events-month selector and dashboard-period button.
- Populate dots for every visible day in the existing calendar, independently of forecast coverage.
- Respect the dashboard date selection before the forecast-series date window.

## 1.1.1 - 2026-09-29
- Allow the events calendar to browse any month independently of the forecast window.
- Fetch and export the displayed calendar range, including dates beyond 30 days.
- Preserve port-country filtering and the existing dashboard day/week/month view.

Versions follow Semantic Versioning. Release tags are immutable source snapshots,
not evidence that a running server has been updated.

## 1.1.0 - 2026-09-21

- Add six-channel scheduled ingestion with authenticated APIs and independent hourly-actual/anomaly storage.
- Preserve traffic history in traffic-history.sqlite3; matching records update while absent dates/ports remain. Raw files and prior values are archived.
- Add Windows Task Scheduler automation, protected credentials, upload checksums, retry receipts and deployment backup tooling.
- Refresh existing dashboard data on source-version changes. Staging QMO/roster changes are not included.
- Migration: stop writers and back up the entire data volume before startup imports legacy files. Restore matching images and data on rollback.

## 1.0.1 - 2026-09-20

- Restore CARTO basemap tiles using a runtime project Basemaps key.
- Resolve dynamic frontend map routes before the backend API proxy.
- Preserve dark/light map styles, retina tiles and attribution.
- Isolated map fix verified on Staging; no QMO, roster or database changes.

## 1.0.0 - 2026-09-09

First formal production-source release, based on `95f566b72f38c58bfa38f6234d7083307d8afd02`.
No application behavior or production data was changed for this baseline.

- Existing Rased dashboard, authentication, monitoring and data-upload workflows.
- Existing events exports and cargo labels, resource shift controls and header.
- Canonical `production` / `staging` branches and one controlled publishing workflow.
- Release numbering, branch inventory, contribution and rollback documentation.

The separate Staging candidate `1.1.0-rc.1` contains dashboard and QMO work that
has not been promoted as part of this production baseline.
