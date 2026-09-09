# Changelog

Versions follow Semantic Versioning. Release tags are immutable source snapshots,
not evidence that a running server has been updated.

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
