/** @type {import('next').NextConfig} */
const buildSha = process.env.GIT_SHA || process.env.NEXT_PUBLIC_RASED_BUILD_SHA || "dev";
const imageTag = process.env.RASED_IMAGE_TAG || process.env.NEXT_PUBLIC_RASED_IMAGE_TAG || buildSha;
const basePath = normalizeBasePath(
  process.env.RASED_BASE_PATH || process.env.NEXT_PUBLIC_RASED_BASE_PATH || "",
);

function normalizeBasePath(value) {
  const trimmed = String(value || "").trim();
  if (!trimmed || trimmed === "/") return "";
  const withLeadingSlash = trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
  return withLeadingSlash.replace(/\/+$/, "");
}

const nextConfig = {
  reactStrictMode: true,
  output: "standalone",
  experimental: {
    proxyClientMaxBodySize: "300mb",
    proxyTimeout: 300000,
  },
  ...(basePath ? { basePath } : {}),
  generateBuildId: async () => buildSha,
  env: {
    NEXT_PUBLIC_RASED_BUILD_SHA: buildSha,
    NEXT_PUBLIC_RASED_IMAGE_TAG: imageTag,
    NEXT_PUBLIC_RASED_BASE_PATH: basePath,
  },
  // Browser clients use one public edge URL. The API stays private inside
  // Docker and is reached through this rewrite.
  async rewrites() {
    const target = process.env.RASED_BACKEND_URL || "http://backend:8000";
    // Dynamic frontend API routes (including map tiles) must resolve before
    // forwarding unmatched API requests to FastAPI.
    return { fallback: [{ source: "/api/:path*", destination: `${target}/api/:path*` }] };
  },
  async headers() {
    return [
      {
        source: "/((?!_next/static|fonts|favicon.ico).*)",
        headers: [
          { key: "Cache-Control", value: "no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0" },
          { key: "Pragma", value: "no-cache" },
          { key: "Expires", value: "0" },
        ],
      },
      {
        source: "/fonts/:path*",
        headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }],
      },
    ];
  },
};

module.exports = nextConfig;
