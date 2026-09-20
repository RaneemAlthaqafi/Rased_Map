# Changelog

Versions follow Semantic Versioning. Release tags are immutable source snapshots,
not evidence that a running server has been updated.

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
