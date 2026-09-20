export const dynamic = "force-dynamic";

type TileParams = { theme: string; z: string; x: string; tile: string };

// Redirect rather than proxy: CARTO retains browser attribution, identity and caching.
// Basemap keys are browser-visible credentials, not private CARTO account API tokens.
export async function GET(_request: Request, context: { params: Promise<TileParams> }) {
  const { theme, z, x, tile } = await context.params;
  const match = /^(\d+)(@2x)?\.png$/.exec(tile);
  const zoom = Number(z);
  const column = Number(x);
  const row = match ? Number(match[1]) : -1;
  const headers = { "Cache-Control": "no-store" };
  if (!(theme === "dark" || theme === "light") || !/^\d+$/.test(z) ||
      !/^\d+$/.test(x) || !match || zoom > 19 ||
      column >= 2 ** zoom || row < 0 || row >= 2 ** zoom) {
    return Response.json({ error: "Invalid map tile" }, { status: 400, headers });
  }
  const key = process.env.CARTO_BASEMAP_API_KEY?.trim();
  if (!key) {
    return Response.json({ error: "CARTO_BASEMAP_API_KEY is not configured" }, { status: 503, headers });
  }
  const url = new URL(`https://basemaps.cartocdn.com/${theme}_nolabels/${zoom}/${column}/${row}${match[2] ?? ""}.png`);
  url.searchParams.set("key", key);
  return new Response(null, { status: 307, headers: { ...headers, Location: url.toString() } });
}
