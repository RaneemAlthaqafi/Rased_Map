/** @type {import('next').NextConfig} */
const fs = require("fs");
const path = require("path");
const buildVersion = new Date().toISOString().replace(/[:.]/g, "-");

// Persist the build version to a JSON file *and* to the `env` config. The
// JSON is read by the API route at runtime (so the server-side build id can
// never silently drift from the client's compile-time value, which would
// trigger a fatal reload loop in <VersionWatcher />).
try {
  fs.writeFileSync(
    path.join(__dirname, "build-version.json"),
    JSON.stringify({ version: buildVersion }, null, 2),
  );
} catch (e) {
  // non-fatal — the API route falls back to "dev"
  // eslint-disable-next-line no-console
  console.warn("[rased] could not write build-version.json:", e);
}

const nextConfig = {
  reactStrictMode: true,
  output: "standalone",
  // Bake a build version into the bundle so we can show it on screen and
  // detect-cached-vs-fresh from the browser side.
  env: {
    NEXT_PUBLIC_BUILD_VERSION: buildVersion,
  },
  // Proxy /api/* to the backend container over the internal Docker network.
  // This means every browser anywhere on the LAN only ever talks to one
  // public port (the frontend's 8080) — no need to also publish 3001 or
  // poke firewall holes for each user device. Falls back to localhost when
  // running outside Docker (dev mode).
  async rewrites() {
    const target = process.env.RASED_BACKEND_URL || "http://backend:8000";
    return [
      { source: "/api/:path*", destination: `${target}/api/:path*` },
    ];
  },
  // Cache headers — ensure browsers on networked devices always fetch fresh
  // HTML pages, while still letting Next's content-hashed bundles cache long.
  async headers() {
    return [
      {
        // HTML pages — never cache, always revalidate.
        source: "/((?!_next/static|favicon.ico|public).*)",
        headers: [
          { key: "Cache-Control", value: "no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0" },
          { key: "Pragma", value: "no-cache" },
          { key: "Expires", value: "0" },
        ],
      },
      {
        // Hashed bundles — safe to cache for a year.
        source: "/_next/static/:path*",
        headers: [
          { key: "Cache-Control", value: "public, max-age=31536000, immutable" },
        ],
      },
    ];
  },
};

module.exports = nextConfig;
