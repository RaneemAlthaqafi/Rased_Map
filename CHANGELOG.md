# Changelog

## 1.2.0-rc.4 - 2026-09-29
- Remove the additional events-month selector and dashboard-period button.
- Populate dots for every visible day in the existing calendar, independently of forecast coverage.
- Respect the dashboard date selection before the forecast-series date window.

## 1.2.0-rc.3 - 2026-09-29
- Split all-port QMO calculation into sequential port/day requests to avoid one unbounded gateway request.
- Show calculation progress and partial-failure context without changing equations or authorization.
- Keep the QMO page open until completion; completed port/day results remain persisted if a later request fails.

## 1.2.0-rc.2 - 2026-09-29
- Allow the events calendar to browse any month independently of the forecast window.
- Fetch and export the displayed calendar range, including dates beyond 30 days.
- Preserve port-country filtering and the existing dashboard day/week/month view.

Versions follow Semantic Versioning. Release tags are immutable source snapshots,
not evidence that a running server has been updated.

## 1.2.0-rc.1 - 2026-09-21

- Add authenticated six-channel scheduled ingestion, transactional history and raw/prior-row archives.
- Add Windows Task Scheduler installation with DPAPI credentials, stable snapshots, checksum receipts and per-environment retry.
- Refresh map, forecast, KPI and event data when committed source versions change; preserve dashboard selection.
- Document approved producer schemas and migration boundaries. Back up data before upgrade; no automatic QMO calculation or new diagnostic widgets.
- Production 1.1.0 receives only this ingestion feature, not the separate Staging roster/QMO stack.

## 1.1.0-rc.2 - 2026-09-17

Staging candidate for employee staffing and shift-roster planning. Not a production promotion or deployment approval.

- Added a dedicated Arabic/English roster page with selected-port staffing, inline editing, validated CSV preview/save, and Excel export.
- Employee rows own shift minimums, independent total staff and role productivity; forecast data is shared by Map, QMO and roster. Added fixed/rotating team settings, cycle reference date and group overrides.
- Added per-shift coverage warnings, daily rest/available/surplus/shortage totals and numeric employee ordering. Rotation can expose shortages and is not an operational coverage guarantee.
- Unified peak detection from forecast volume, preserving QMO's two-decimal threshold comparison. Forecasts override conflicting RATIO values in the reviewed implementation; this is a documented behavioral change, not an assertion of unchanged equations for inconsistent inputs.
- Scoped Admin capacity/employee replacement to ports in each file; roster CSV updates matching selected-port groups. Invalid uploads preserve saved inputs.
- Schema/contract notes: Employee CSV now requires Total Employees and Productivity per Hour; roster CSV additionally requires Work Days and Rest Days. Legacy unknown totals require completion before roster generation. Forecast storage and roster schema migrate on startup; back up before upgrading.
- Migration and rollback: [QMO roster migration runbook](docs/QMO-ROSTER-MIGRATION.md). Test evidence and calculation-policy limitations: [verification report](docs/QMO-ROSTER-VERIFICATION.md).

## 1.1.0-rc.1 - 2026-09-09

First formal Staging candidate, based on `4b0dbe47397c9a6df2975e813627fc23b812bb42`.
The integration merge preserves that application tree and includes the production
baseline in its ancestry. This is not a Production promotion.

- Integrated persistent QMO administrator/manager flow with authenticated APIs,
  scenario ownership, permitted ports, Arabic/English UI and navigation.
- Refined QMO staffing/capacity calculations, selected-port/date calculation,
  clearer shift staffing results and the forecast-date calendar.
- Staging dashboard hierarchy, alerts, event rail and responsive resource tables.
- Existing frontend-only Staging updater using commit-specific Docker images.
- Canonical branch workflow, release metadata and contribution guidance.

No database was migrated and no running server was changed for this organization.
Remaining upload contributions and local newsletter work are tracked separately
in `docs/VERSION-CONTROL.md`; they are not silently included in this candidate.

## 1.0.0 - 2026-09-09

First formal production-source release, based on `95f566b72f38c58bfa38f6234d7083307d8afd02`.
No application behavior or production data was changed for this baseline.

- Existing Rased dashboard, authentication, monitoring and data-upload workflows.
- Existing events exports and cargo labels, resource shift controls and header.
- Canonical `production` / `staging` branches and one controlled publishing workflow.
- Release numbering, branch inventory, contribution and rollback documentation.

The separate Staging candidate `1.1.0-rc.1` contains dashboard and QMO work that
has not been promoted as part of this production baseline.
