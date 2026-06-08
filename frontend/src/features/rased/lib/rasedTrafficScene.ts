/**
 * Rased traffic scene builder.
 *
 * Turns the real port data + a traffic snapshot into a deterministic, seeded
 * arrangement of lanes and vehicles around each Saudi land port. This is a
 * *visual flow simulation* — each marker represents sampled traffic, never a
 * one-to-one mapping of real vehicles.
 *
 * The builder is pure: same inputs → same scene. RasedMap renders the result on
 * dedicated Leaflet panes and animates vehicles with a delta-time rAF loop.
 *
 * Design rules enforced here:
 *  - Skip ports whose snapshot isn't real (`isReal !== true`).
 *  - Density scales with congestion, drops on mobile and at far zoom.
 *  - Cargo-heavy ports show trucks; passenger-heavy ports show cars; mixed ports
 *    add the occasional van.
 *  - Inbound vs outbound travel in offset bands on opposite sides of the corridor.
 *  - Severe ports get denser, slower, queued vehicles; low ports stay calm/sparse.
 *  - Per-port and global vehicle caps (desktop/mobile) are respected.
 */

import type { PortSeed } from "../data/ports";
import type { PortTrafficSnapshot } from "../types";
import type { RasedVehicleKind } from "./rasedVehicleDesign";

export type FlowDirection = "inbound" | "outbound";

export interface TrafficLane {
  id: string;
  from: [number, number];
  to: [number, number];
  direction: FlowDirection;
  color: string;
  weight: number;
  opacity: number;
  dashArray?: string;
}

export interface TrafficVehicle {
  id: string;
  portCd: string;
  kind: RasedVehicleKind;
  direction: FlowDirection;
  from: [number, number];
  to: [number, number];
  /** Seeded start position along the lane, 0..1. */
  progress: number;
  /** Travel speed in lane-fractions per second (delta-time driven). */
  speed: number;
  /** Compass heading of travel (0 = north, clockwise). */
  headingDeg: number;
  scale: number;
  glow: string;
  queued: boolean;
  selected: boolean;
  muted: boolean;
}

export interface PortTrafficScene {
  portCd: string;
  lanes: TrafficLane[];
  vehicles: TrafficVehicle[];
}

export interface TrafficSceneContext {
  zoom: number;
  isMobile: boolean;
  theme: "dark" | "light";
  selectedPortCd: string | null;
  reducedMotion: boolean;
  /** Returns true when a port's snapshot passes the active congestion filter. */
  passesFilter: (snap: PortTrafficSnapshot) => boolean;
}

export interface TrafficScenesResult {
  scenes: PortTrafficScene[];
  totalVehicles: number;
}

type CongestionLevel = PortTrafficSnapshot["congestionLevel"];

/* ── Caps ─────────────────────────────────────────────────────────────────── */

const PER_PORT_CAP = { desktop: 10, mobile: 5 } as const;
const TOTAL_CAP = { desktop: 60, mobile: 28 } as const;

/* ── Zoom thresholds ──────────────────────────────────────────────────────── */

export const ZOOM_VEHICLES_MIN = 4.8;    // below this: no vehicles (covers the default national view)
const ZOOM_ROADS_MIN = 6.6;              // >= this: road lines fade in under the cars
const ZOOM_RICH = 8.5;                   // >= this: largest cars + fullest routes

/* ── Seeded RNG (deterministic per port) ──────────────────────────────────── */

function hashSeed(input: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* ── Geometry (pixel-anchored) ────────────────────────────────────────────────
   Vehicles are arranged in SCREEN-PIXEL space relative to the port and then
   projected to lat/lng, so the platoon keeps a constant on-screen size/position
   at every zoom (it never collapses onto the label at the national view). */

/** Web-Mercator metres-per-pixel at a latitude + zoom (256px tiles, EPSG:3857). */
function metersPerPixel(lat: number, zoom: number): number {
  return (156543.03392 * Math.cos((lat * Math.PI) / 180)) / Math.pow(2, zoom);
}

/** Vehicle marker size (px) by zoom. Kept clearly readable even at the national
 *  zoomed-out view (high floor) so cars + roads are obvious without zooming in;
 *  grows a bit further as you zoom in. Shared with RasedMap so the road spacing
 *  and the divIcon size stay in sync. */
export function vehiclePixelSize(zoom: number): number {
  return Math.round(lerp(42, 54, clamp01((zoom - ZOOM_VEHICLES_MIN) / (ZOOM_RICH - ZOOM_VEHICLES_MIN))));
}

function clamp01(v: number): number {
  return Math.min(1, Math.max(0, v));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/* ── Glow palette (congestion affects glow/lane/underlight only) ──────────── */

function glowForLevel(level: CongestionLevel, theme: "dark" | "light"): string {
  const dark = theme === "dark";
  switch (level) {
    case "severe": return dark ? "rgba(232, 74, 65, 0.78)" : "rgba(232, 74, 65, 0.42)";
    case "high": return dark ? "rgba(250, 187, 51, 0.74)" : "rgba(250, 187, 51, 0.38)";
    case "moderate": return dark ? "rgba(9, 150, 212, 0.70)" : "rgba(9, 150, 212, 0.34)";
    default: return dark ? "rgba(79, 187, 189, 0.66)" : "rgba(79, 187, 189, 0.30)";
  }
}

/* ── Per-port density ─────────────────────────────────────────────────────── */

const COUNT_RANGE: Record<CongestionLevel, { deskMin: number; deskMax: number; mobMin: number; mobMax: number }> = {
  low: { deskMin: 1, deskMax: 2, mobMin: 0, mobMax: 1 },
  moderate: { deskMin: 2, deskMax: 4, mobMin: 1, mobMax: 2 },
  high: { deskMin: 4, deskMax: 7, mobMin: 2, mobMax: 4 },
  severe: { deskMin: 6, deskMax: 10, mobMin: 3, mobMax: 5 },
};

/** Fraction of full detail to render at the current zoom (far zoom → sparser). */
function zoomDensityFactor(zoom: number): number {
  if (zoom < ZOOM_VEHICLES_MIN) return 0;
  if (zoom >= ZOOM_RICH) return 1;
  // 5.7 → ~0.45, 8.5 → 1.0
  return clamp01(lerp(0.45, 1, (zoom - ZOOM_VEHICLES_MIN) / (ZOOM_RICH - ZOOM_VEHICLES_MIN)));
}

function desiredPortCount(
  snap: PortTrafficSnapshot,
  ctx: TrafficSceneContext,
  selected: boolean,
  rng: () => number
): number {
  const range = COUNT_RANGE[snap.congestionLevel];
  const min = ctx.isMobile ? range.mobMin : range.deskMin;
  const max = ctx.isMobile ? range.mobMax : range.deskMax;
  // Higher score pushes toward the upper end of the band; seeded jitter keeps
  // ports from all landing on the same number.
  const scoreT = clamp01(snap.congestionScore / 100);
  const base = Math.round(lerp(min, max, scoreT * 0.8 + rng() * 0.2));
  const zoomScaled = Math.round(base * zoomDensityFactor(ctx.zoom));
  let count = Math.max(selected ? 1 : min, zoomScaled);
  // Selected port reads a touch denser so its corridor feels alive.
  if (selected && !ctx.isMobile) count = Math.min(max, count + 1);
  const cap = ctx.isMobile ? PER_PORT_CAP.mobile : PER_PORT_CAP.desktop;
  return Math.min(cap, Math.max(0, count));
}

/* ── Vehicle mix ──────────────────────────────────────────────────────────── */

function truckShareFor(port: PortSeed, snap: PortTrafficSnapshot): number {
  const cars = Math.max(0, snap.cars);
  const trucks = Math.max(0, snap.trucks);
  const observed = cars + trucks > 0 ? trucks / (cars + trucks) : port.truckBias;
  // Blend observed mix with the port's structural truck bias.
  return clamp01(observed * 0.6 + port.truckBias * 0.4);
}

/**
 * Assign a kind to each of `count` vehicles. Cargo-heavy ports skew trucks,
 * passenger-heavy ports skew cars, and reasonably mixed ports get the occasional
 * van. Deterministic given the seeded rng.
 */
function buildKindList(
  port: PortSeed,
  snap: PortTrafficSnapshot,
  count: number,
  rng: () => number
): RasedVehicleKind[] {
  if (count <= 0) return [];
  const truckShare = truckShareFor(port, snap);
  const passengerShare = clamp01(port.passengerBias);
  // "Mixed" when neither cars nor trucks clearly dominate.
  const mixed = truckShare > 0.3 && truckShare < 0.72 && passengerShare > 0.35;

  let trucks = Math.round(count * truckShare);
  let vans = mixed ? Math.min(count - trucks, count >= 4 ? 1 : 0) : 0;
  // Cargo-heavy ports must always show at least one truck; passenger-heavy must
  // always show at least one car.
  if (truckShare >= 0.6 && trucks === 0 && count > 0) trucks = 1;
  trucks = Math.min(trucks, count);
  vans = Math.min(vans, count - trucks);
  const cars = Math.max(0, count - trucks - vans);

  const list: RasedVehicleKind[] = [
    ...Array<RasedVehicleKind>(trucks).fill("truck"),
    ...Array<RasedVehicleKind>(vans).fill("van"),
    ...Array<RasedVehicleKind>(cars).fill("car"),
  ];
  // Fisher–Yates shuffle so kinds interleave across lanes, seeded for stability.
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

/* ── Speed (severe = slower, delta-time fractions per second) ──────────────── */

function speedForLevel(level: CongestionLevel): number {
  switch (level) {
    case "severe": return 0.022;   // crawling queues
    case "high": return 0.045;
    case "moderate": return 0.075;
    default: return 0.10;          // calm, free-flowing
  }
}

/* ── Single-port scene: a clear glowing ROAD with traffic on it ───────────────
   Each port grows a divided highway that runs OUT of the crossing along the
   corridor direction (always extended upward from the dot so it never covers the
   label below). Two lanes — outbound + inbound — carry cars that actually drive
   along the road; the more congested the port, the more cars (and the slower &
   more queued they move). Everything is pixel-anchored so the road stays a clear,
   readable size at the national/zoomed-out view. */

function buildPortScene(
  port: PortSeed,
  snap: PortTrafficSnapshot,
  count: number,
  ctx: TrafficSceneContext,
  selected: boolean
): PortTrafficScene {
  const rng = mulberry32(hashSeed(`${port.portCd}:${snap.congestionLevel}`));
  const level = snap.congestionLevel;
  const glow = glowForLevel(level, ctx.theme);

  const mpp = metersPerPixel(port.latitude, ctx.zoom);
  const cosLat = Math.max(0.35, Math.cos((port.latitude * Math.PI) / 180));
  // Convert a screen-pixel offset (x = east, y = down) to a lat/lng near the port.
  const at = (dxPx: number, dyPx: number): [number, number] => [
    port.latitude + (-dyPx * mpp) / 1000 / 111,
    port.longitude + (dxPx * mpp) / 1000 / (111 * cosLat),
  ];

  const size = vehiclePixelSize(ctx.zoom);
  const carGap = size * 0.95;

  // Corridor screen vectors (true route direction) and its perpendicular.
  const r = (port.corridorBearingDeg * Math.PI) / 180;
  const ax = Math.sin(r);            // along the corridor
  const ay = -Math.cos(r);
  let px = Math.cos(r);              // perpendicular, flipped to point "up"
  let py = Math.sin(r);
  if (py > 0) { px = -px; py = -py; }

  const totalFlow = Math.max(1, snap.inboundVehicles + snap.outboundVehicles);
  const outboundShare = clamp01(snap.outboundVehicles / totalFlow);
  const kinds = buildKindList(port, snap, count, rng);

  const lanes: TrafficLane[] = [];
  const vehicles: TrafficVehicle[] = [];
  const lineT = clamp01((ctx.zoom - ZOOM_ROADS_MIN) / (ZOOM_RICH - ZOOM_ROADS_MIN));

  // ── OVERVIEW (national/far): one neat, evenly-spaced row of moving cars,
  //    floating just above the dot (clear of the label) and aligned along the
  //    real corridor. No road lines — keeps the overview clean. ────────────────
  if (lineT <= 0) {
    const n = Math.min(count, ctx.isMobile ? 2 : 3);
    const forward = outboundShare >= 0.5;
    const heading = forward ? port.corridorBearingDeg : port.corridorBearingDeg + 180;
    const upOffset = 14 + size * 0.5;                 // just above the ring, off the label below
    const travelHalf = ((n - 1) * carGap) / 2 + size * 0.7;
    const segA = at(-ax * travelHalf, -upOffset - ay * travelHalf);
    const segB = at(ax * travelHalf, -upOffset + ay * travelHalf);
    const from = forward ? segA : segB;
    const to = forward ? segB : segA;
    for (let k = 0; k < n; k++) {
      const kind = kinds[k] ?? "car";
      const queued = level === "severe" || (level === "high" && rng() < 0.4);
      const speedBase = speedForLevel(level);
      const speed = queued ? speedBase * 0.4 : speedBase * (0.85 + rng() * 0.3);
      const scale = (kind === "truck" ? 1.06 : kind === "van" ? 1.0 : 0.94) + (selected ? 0.06 : 0);
      // Evenly spaced by carGap within the travel segment, centred above the dot.
      const baseProg = 0.5 + ((k - (n - 1) / 2) * carGap) / (2 * travelHalf);
      vehicles.push({
        id: `${port.portCd}-${k}`,
        portCd: port.portCd,
        kind,
        direction: forward ? "outbound" : "inbound",
        from, to,
        progress: forward ? baseProg : 1 - baseProg,
        speed,
        headingDeg: heading,
        scale,
        glow,
        queued,
        selected,
        muted: false,
      });
    }
    return { portCd: port.portCd, lanes, vehicles };
  }

  // ── DETAIL (zoomed in): a divided road along the real corridor; cars sit on
  //    the port's own line, road lines fade in with zoom. ──────────────────────
  const outCount = Math.max(count >= 2 ? 1 : 0, Math.min(count - 1, Math.round(count * outboundShare)));
  const inCount = count - outCount;
  const laneSep = size * 0.7;
  const maxN = Math.max(outCount, inCount, 1);
  const roadLenPx = Math.max(size * 2.0, (maxN - 1) * carGap + size * 1.2); // always fits the cars (no overlap)
  const half = roadLenPx / 2;

  const dirs: Array<{ direction: FlowDirection; n: number; laneSign: number; heading: number; forward: boolean }> = [];
  if (outCount > 0) dirs.push({ direction: "outbound", n: outCount, laneSign: 1, heading: port.corridorBearingDeg, forward: true });
  if (inCount > 0) dirs.push({ direction: "inbound", n: inCount, laneSign: -1, heading: port.corridorBearingDeg + 180, forward: false });

  let vi = 0;
  for (const d of dirs) {
    const perp = (d.laneSign * laneSep) / 2;
    const cx = px * perp;
    const cy = py * perp;
    const a = at(cx - ax * half, cy - ay * half);
    const b = at(cx + ax * half, cy + ay * half);
    const from = d.forward ? a : b;
    const to = d.forward ? b : a;

    lanes.push({
      id: `${port.portCd}-${d.direction}-glow`,
      from: a, to: b, direction: d.direction,
      color: glow, weight: size * 0.6, opacity: 0.16 * lineT * (selected ? 1.5 : 1),
    });
    lanes.push({
      id: `${port.portCd}-${d.direction}`,
      from: a, to: b, direction: d.direction,
      color: glow, weight: Math.max(2.5, size * 0.16), opacity: 0.6 * lineT * (selected ? 1.25 : 1),
      dashArray: `${Math.round(size * 0.5)} ${Math.round(size * 0.34)}`,
    });

    for (let k = 0; k < d.n; k++) {
      const kind = kinds[vi] ?? "car";
      const queued = level === "severe" || (level === "high" && rng() < 0.4);
      const speedBase = speedForLevel(level);
      const speed = queued ? speedBase * 0.35 : speedBase * (0.85 + rng() * 0.3);
      const scale = (kind === "truck" ? 1.08 : kind === "van" ? 1.0 : 0.94) + (selected ? 0.06 : 0);
      const progress = d.n === 1 ? (d.forward ? 0.42 : 0.58) : (k + 0.5) / d.n;

      vehicles.push({
        id: `${port.portCd}-${vi}`,
        portCd: port.portCd,
        kind,
        direction: d.direction,
        from, to,
        progress,
        speed,
        headingDeg: d.heading,
        scale,
        glow,
        queued,
        selected,
        muted: false,
      });
      vi++;
    }
  }

  return { portCd: port.portCd, lanes, vehicles };
}

/* ── Zoom / priority gating ───────────────────────────────────────────────── */

function portRenderable(
  _port: PortSeed,
  snap: PortTrafficSnapshot,
  ctx: TrafficSceneContext
): boolean {
  // Show every real-data port that passes the filter once we're above the
  // vehicle-zoom floor, so the user can compare busy vs calm across all ports
  // at the national view. Density (platoon size) carries the busyness signal;
  // the global cap still protects the busiest ports first.
  if (snap.isReal !== true) return false;
  if (!ctx.passesFilter(snap)) return false;
  if (ctx.zoom < ZOOM_VEHICLES_MIN) return false;
  return true;
}

function priorityScore(snap: PortTrafficSnapshot, port: PortSeed, selected: boolean): number {
  let score = 0;
  if (selected) score += 1_000_000;
  score += snap.congestionLevel === "severe" ? 8000 : snap.congestionLevel === "high" ? 4000 : snap.congestionLevel === "moderate" ? 1000 : 0;
  score += port.baselinePriority === "tier1" ? 500 : port.baselinePriority === "tier2" ? 200 : 0;
  score += snap.congestionScore;
  return score;
}

/* ── Public entry: build all scenes with global caps ──────────────────────── */

export function buildTrafficScenes(
  ports: PortSeed[],
  snapByPort: Map<string, PortTrafficSnapshot>,
  ctx: TrafficSceneContext
): TrafficScenesResult {
  if (ctx.zoom < ZOOM_VEHICLES_MIN) return { scenes: [], totalVehicles: 0 };

  const totalCap = ctx.isMobile ? TOTAL_CAP.mobile : TOTAL_CAP.desktop;

  // Candidate ports, sorted by priority so caps protect the most important.
  const candidates = ports
    .map((port) => {
      const snap = snapByPort.get(port.portCd);
      if (!snap) return null;
      const selected = port.portCd === ctx.selectedPortCd;
      if (!portRenderable(port, snap, ctx)) return null;
      return { port, snap, selected, score: priorityScore(snap, port, selected) };
    })
    .filter((c): c is { port: PortSeed; snap: PortTrafficSnapshot; selected: boolean; score: number } => c !== null)
    .sort((a, b) => b.score - a.score);

  const scenes: PortTrafficScene[] = [];
  let budget = totalCap;

  for (const { port, snap, selected } of candidates) {
    if (budget <= 0) break;
    const rng = mulberry32(hashSeed(`count:${port.portCd}:${snap.congestionScore}`));
    let count = desiredPortCount(snap, ctx, selected, rng);
    count = Math.min(count, budget);
    if (count <= 0) continue;
    const scene = buildPortScene(port, snap, count, ctx, selected);
    if (scene.vehicles.length === 0) continue;
    scenes.push(scene);
    budget -= scene.vehicles.length;
  }

  const totalVehicles = scenes.reduce((n, s) => n + s.vehicles.length, 0);
  return { scenes, totalVehicles };
}
