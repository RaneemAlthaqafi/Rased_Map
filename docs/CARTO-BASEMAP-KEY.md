# CARTO basemap key

CARTO now requires a project Basemaps key for raster tiles:
https://carto.com/basemaps/apikey/

Use a Rased-owned Basemaps key, not a private CARTO account API token.
The browser sees this key in redirected tile requests. Configure provider-side
restrictions appropriate to the deployed site's origin, and retain attribution.
The owner must review the provider terms when requesting the key.

Set `CARTO_BASEMAP_API_KEY` on the frontend container at runtime. No image rebuild
is needed to change the key. Both root and `/staging` paths are supported.
Do not commit keys. Keep local environment files and deployment overrides private.

The local tile route validates coordinates and redirects only to CARTO, appending
the encoded key. It does not proxy/cache map images or bypass provider access rules.
Missing configuration returns 503; do not deploy this change without the key.

Verify Staging before promoting the isolated fix to Production:
1. Set the key on staging-frontend and recreate only that service.
2. Open `/staging/rased`; verify dark/light themes, zoom and port markers.
3. Verify tile redirects return actual PNGs without the watermark, including retina.
4. Repeat on Production only after Staging verification; do not promote unrelated QMO changes.

Tests: `node --test frontend/tests/map-tiles.test.mjs` (Node 24).
No live authorized tile verification is possible without a project key.
