/**
 * Tiny endpoint that reports the frontend container's build version.
 *
 * Source of truth is a JSON file written at config-time in next.config.js.
 * Reading from that file (rather than process.env) guarantees the server
 * returns the EXACT same string that was inlined into the client bundle —
 * critical because <VersionWatcher /> compares them and any drift triggers
 * a force-reload (which would loop forever if they diverged).
 */
import fs from "node:fs";
import path from "node:path";

export const dynamic = "force-dynamic";
export const revalidate = 0;

let cachedVersion: string | null = null;
function readBuildVersion(): string {
  if (cachedVersion !== null) return cachedVersion;
  try {
    // The JSON sits next to next.config.js. In `output: "standalone"` builds
    // it gets copied into the runtime bundle root.
    const candidates = [
      path.join(process.cwd(), "build-version.json"),
      path.join(__dirname, "..", "..", "..", "..", "build-version.json"),
    ];
    for (const p of candidates) {
      if (fs.existsSync(p)) {
        const raw = JSON.parse(fs.readFileSync(p, "utf-8"));
        if (raw?.version) {
          cachedVersion = String(raw.version);
          return cachedVersion;
        }
      }
    }
  } catch { /* swallow */ }
  // Last resort — env-derived value (may differ from client; the watcher
  // detects this kind of mismatch and refuses to reload).
  cachedVersion = process.env.NEXT_PUBLIC_BUILD_VERSION ?? "dev";
  return cachedVersion;
}

export async function GET() {
  const version = readBuildVersion();
  return new Response(
    JSON.stringify({ version, served_at: new Date().toISOString() }),
    {
      status: 200,
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
        "Pragma": "no-cache",
        "Expires": "0",
      },
    },
  );
}
