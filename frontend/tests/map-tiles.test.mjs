import assert from "node:assert/strict";
import { test } from "node:test";
import nextConfig from "../next.config.js";
import { GET } from "../src/app/api/map-tiles/[theme]/[z]/[x]/[tile]/route.ts";

test("backend proxy runs only after dynamic frontend API routes", async () => {
  const rewrites = await nextConfig.rewrites();
  assert.equal(Array.isArray(rewrites), false);
  assert.equal(rewrites.beforeFiles, undefined);
  assert.equal(rewrites.afterFiles, undefined);
  assert.equal(rewrites.fallback[0].source, "/api/:path*");
});

test("runtime CARTO configuration, themes, retina and invalid tile requests", async () => {
  const original = process.env.CARTO_BASEMAP_API_KEY;
  const request = (params) => GET(new Request("http://localhost/api/map-tiles"), {
    params: Promise.resolve({ theme: "dark", z: "5", x: "20", tile: "13.png", ...params }),
  });
  try {
    delete process.env.CARTO_BASEMAP_API_KEY;
    assert.equal((await request()).status, 503);
    process.env.CARTO_BASEMAP_API_KEY = "test&key=encoded";
    for (const theme of ["dark", "light"]) {
      const result = await request({ theme, tile: "13@2x.png" });
      assert.equal(result.status, 307);
      const location = new URL(result.headers.get("location"));
      assert.equal(location.origin, "https://basemaps.cartocdn.com");
      assert.equal(location.pathname, `/${theme}_nolabels/5/20/13@2x.png`);
      assert.equal(location.searchParams.get("key"), "test&key=encoded");
      assert.equal(result.headers.get("cache-control"), "no-store");
    }
    process.env.CARTO_BASEMAP_API_KEY = "rotated";
    assert.equal(new URL((await request()).headers.get("location")).searchParams.get("key"), "rotated");
    for (const params of [{ theme: "evil.example" }, { z: "20" }, { z: "-1" },
      { x: "32" }, { tile: "32.png" }, { tile: "13.svg" }, { x: "NaN" }]) {
      assert.equal((await request(params)).status, 400);
    }
  } finally {
    if (original === undefined) delete process.env.CARTO_BASEMAP_API_KEY;
    else process.env.CARTO_BASEMAP_API_KEY = original;
  }
});
