/**
 * Rased vehicle marker builder.
 *
 * Produces the inner HTML for a Leaflet `divIcon` that renders a single
 * pre-rendered 3D vehicle sprite (Chequered Ink 3D Cars pack, normalized under
 * `/public/rased/fleet/<kind>/<heading>.png`). Each vehicle ships 16 directional
 * frames named by the compass heading the front points toward (0 = North/up,
 * clockwise): 000, 022, 045, 067, 090, 112, 135, 157, 180, 202, 225, 247, 270,
 * 292, 315, 337.
 *
 * We pick the nearest directional frame for a requested `rotationDeg` rather than
 * CSS-rotating one flat image — these are isometric 3/4 sprites, so rotating them
 * tilts the whole perspective and looks wrong. CSS rotation is only used as a
 * fallback when a frame is genuinely missing.
 *
 * Everything that reaches inline styles (rotation, scale, glow) is clamped or
 * validated so the caller cannot inject arbitrary CSS.
 */

export type RasedVehicleKind = "car" | "truck" | "van";

export interface RasedVehicleDesignOptions {
  kind: RasedVehicleKind;
  rotationDeg: number;
  scale: number;
  glow: string;
  theme: "dark" | "light";
  congestionLevel: "low" | "moderate" | "high" | "severe";
  selected?: boolean;
  muted?: boolean;
  queued?: boolean;
}

/** Heading buckets that have a rendered sprite frame, in degrees. */
export const FLEET_HEADINGS = [
  0, 22, 45, 67, 90, 112, 135, 157, 180, 202, 225, 247, 270, 292, 315, 337,
] as const;

const VALID_KINDS: ReadonlySet<string> = new Set(["car", "truck", "van"]);
const VALID_LEVELS: ReadonlySet<string> = new Set(["low", "moderate", "high", "severe"]);

// Sprites live in public/, which Next serves UNDER the configured basePath
// (e.g. "/staging"). The basePath is inlined at build time via this public env
// var, so the sprite URL must be prefixed exactly like the app's other static
// assets (logos, etc.). Empty for production/local (no basePath).
const FLEET_BASE_PATH = (process.env.NEXT_PUBLIC_RASED_BASE_PATH ?? "").replace(/\/+$/, "");

const DEFAULT_GLOW_BY_LEVEL: Record<RasedVehicleDesignOptions["congestionLevel"], string> = {
  low: "#4FBBBD",
  moderate: "#0996D4",
  high: "#FABB33",
  severe: "#E84A41",
};

/** Accepts #rgb / #rgba / #rrggbb / #rrggbbaa, rgb(...) and rgba(...) only. */
const COLOR_RE = /^#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$|^rgba?\(\s*[\d.,%\s/]+\)$/;

function clampNumber(value: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

/** Normalize any angle into [0, 360). */
export function normalizeHeading(deg: number): number {
  if (!Number.isFinite(deg)) return 0;
  return ((deg % 360) + 360) % 360;
}

/**
 * Choose the rendered frame nearest to `headingDeg` and report any residual
 * angle (max ±11.25°) so a caller can optionally apply a tiny CSS nudge — though
 * for the isometric sprites we leave residual at 0 on screen.
 */
export function nearestFleetFrame(headingDeg: number): { frame: string; residualDeg: number } {
  const h = normalizeHeading(headingDeg);
  const step = 360 / FLEET_HEADINGS.length; // 22.5
  const index = Math.round(h / step) % FLEET_HEADINGS.length;
  // IMPORTANT: the filename must come from FLEET_HEADINGS (the actual on-disk
  // names: 000,022,045,067,...), NOT round(index*22.5) which would yield
  // 023/068/113/... and 404. The true angle (index*step) is only used for the
  // residual.
  const exact = index * step; // the true heading the chosen frame represents
  const frame = String(FLEET_HEADINGS[index]).padStart(3, "0"); // e.g. 67.5 -> "067"
  let residual = h - exact;
  if (residual > 180) residual -= 360;
  if (residual < -180) residual += 360;
  return { frame, residualDeg: residual };
}

function sanitizeGlow(
  glow: string,
  level: RasedVehicleDesignOptions["congestionLevel"]
): string {
  if (typeof glow === "string" && COLOR_RE.test(glow.trim())) return glow.trim();
  return DEFAULT_GLOW_BY_LEVEL[level] ?? DEFAULT_GLOW_BY_LEVEL.low;
}

function escapeAttr(value: string): string {
  return value.replace(/[<>"'&]/g, (c) =>
    c === "<" ? "&lt;" :
    c === ">" ? "&gt;" :
    c === '"' ? "&quot;" :
    c === "'" ? "&#39;" : "&amp;"
  );
}

/**
 * Build the inner HTML for a vehicle marker. The returned string is safe to hand
 * to `L.divIcon({ html })` — all dynamic values are validated/clamped.
 */
export function buildRasedVehicleHtml(options: RasedVehicleDesignOptions): string {
  const kind: RasedVehicleKind = VALID_KINDS.has(options.kind) ? options.kind : "car";
  const level = VALID_LEVELS.has(options.congestionLevel) ? options.congestionLevel : "low";
  const theme = options.theme === "light" ? "light" : "dark";
  const scale = clampNumber(options.scale, 0.4, 2.6, 1);
  const glow = sanitizeGlow(options.glow, level);

  const { frame, residualDeg } = nearestFleetFrame(options.rotationDeg);
  // Directional frames exist for every bucket, so we never CSS-rotate the
  // isometric sprite here. The residual is exposed via a data attribute purely
  // for debugging / the QA preview; visual rotation stays 0.
  const cssRotation = 0;

  const stateClasses = [
    options.selected ? "is-selected" : "",
    options.muted ? "is-muted" : "",
    options.queued ? "is-queued" : "",
  ].filter(Boolean).join(" ");

  const className = `rased-vehicle rased-vehicle-${kind} congestion-${level}${stateClasses ? " " + stateClasses : ""}`;
  const src = `${FLEET_BASE_PATH}/rased/fleet/${kind}/${frame}.png`;
  const style =
    `--vehicle-rotation:${cssRotation}deg;` +
    `--vehicle-scale:${scale};` +
    `--vehicle-glow:${escapeAttr(glow)}`;

  return (
    `<div class="${className}" data-theme="${theme}" data-frame="${frame}" data-residual="${residualDeg.toFixed(1)}" style="${style}">` +
    `<span class="rased-vehicle-underlight" aria-hidden="true"></span>` +
    `<img class="rased-vehicle-sprite" src="${escapeAttr(src)}" alt="" draggable="false" aria-hidden="true" />` +
    `</div>`
  );
}
