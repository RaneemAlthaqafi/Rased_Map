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

export const ZOOM_VEHICLES_MIN = 5.7;   // below this: no vehicles at all
const ZOOM_PRIORITY_ONLY = 6.8;         // 5.7–6.8: only selected/severe/high/tier1
const ZOOM_RICH = 8.5;                  // >= 8.5: richer selected/severe detail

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

/* ── Geometry ─────────────────────────────────────────────────────────────── */

function moveByKm(lat: number, lng: number, bearingDeg: number, km: number): [number, number] {
  const bearing = (bearingDeg * Math.PI) / 180;
  const kmLat = 1 / 111;
  const kmLng = 1 / (111 * Math.max(0.35, Math.cos((lat * Math.PI) / 180)));
  return [lat + Math.cos(bearing) * km * kmLat, lng + Math.sin(bearing) * km * kmLng];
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

/* ── Lane geometry ────────────────────────────────────────────────────────── */

function laneLengthKm(level: CongestionLevel): number {
  switch (level) {
    case "severe": return 9.5;   // longer, denser queues
    case "high": return 7.5;
    case "moderate": return 6;
    default: return 4.6;
  }
}

function lanesPerDirection(level: CongestionLevel, zoom: number): number {
  const detail = zoom >= ZOOM_RICH ? 1 : 0;
  switch (level) {
    case "severe": return Math.min(3, 2 + detail);
    case "high": return Math.min(2, 1 + detail);
    default: return 1;
  }
}

/* ── Single-port scene ────────────────────────────────────────────────────── */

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
  const corridor = port.corridorBearingDeg;
  const perpBearing = corridor + 90;
  const lengthKm = laneLengthKm(level);
  const lanesEach = lanesPerDirection(level, ctx.zoom);
  const bandOffsetKm = 0.9;
  const laneGapKm = 0.6;

  const totalFlow = Math.max(1, snap.inboundVehicles + snap.outboundVehicles);
  const outboundShare = clamp01(snap.outboundVehicles / totalFlow);

  const lanes: TrafficLane[] = [];
  // direction → array of lane geometries (each: from/to + heading)
  const laneGeo: Record<FlowDirection, Array<{ from: [number, number]; to: [number, number]; heading: number; id: string }>> = {
    inbound: [],
    outbound: [],
  };

  const directions: FlowDirection[] = ["outbound", "inbound"];
  for (const direction of directions) {
    const sign = direction === "outbound" ? 1 : -1;
    const heading = direction === "outbound" ? corridor : corridor + 180;
    for (let li = 0; li < lanesEach; li++) {
      const laneDelta = (li - (lanesEach - 1) / 2) * laneGapKm;
      const offsetKm = sign * bandOffsetKm + laneDelta;
      const [cLat, cLng] = moveByKm(port.latitude, port.longitude, perpBearing, offsetKm);
      const start = moveByKm(cLat, cLng, corridor, -lengthKm / 2);
      const end = moveByKm(cLat, cLng, corridor, lengthKm / 2);
      // Travel from "behind" to "ahead" of the port along the heading.
      const from: [number, number] = direction === "outbound" ? start : end;
      const to: [number, number] = direction === "outbound" ? end : start;
      const id = `${port.portCd}-${direction}-${li}`;
      laneGeo[direction].push({ from, to, heading, id });

      lanes.push({
        id,
        from: start,
        to: end,
        direction,
        color: glow,
        weight: (level === "severe" ? 2.8 : level === "high" ? 2.4 : 2.0) * (selected ? 1.15 : 1),
        opacity: (level === "severe" ? 0.34 : level === "high" ? 0.27 : 0.2) * (selected ? 1.25 : 1),
        dashArray: direction === "outbound" ? "14 12" : "8 12",
      });
    }
  }

  const kinds = buildKindList(port, snap, count, rng);
  const outboundCount = Math.round(count * outboundShare);
  const vehicles: TrafficVehicle[] = [];

  for (let i = 0; i < count; i++) {
    const direction: FlowDirection = i < outboundCount ? "outbound" : "inbound";
    const dirLanes = laneGeo[direction].length ? laneGeo[direction] : laneGeo.outbound;
    const lane = dirLanes[i % dirLanes.length];
    const kind = kinds[i] ?? "car";

    // Spread vehicles along the lane, seeded, with light jitter so they don't
    // line up perfectly.
    const lanePop = Math.max(1, Math.ceil(count / Math.max(1, lanes.length)));
    const slot = Math.floor(i / Math.max(1, dirLanes.length));
    const base = lanePop === 1 ? 0.5 : (slot + 0.5) / lanePop;
    const jitter = (rng() - 0.5) * 0.12;
    const progress = clamp01(base + jitter);

    // Severe (and some high) ports show queued, near-stationary vehicles.
    const queued = level === "severe" || (level === "high" && rng() < 0.4);
    const speedBase = speedForLevel(level);
    const speed = queued ? speedBase * 0.35 : speedBase * (0.85 + rng() * 0.3);

    const scale =
      (kind === "truck" ? 1.08 : kind === "van" ? 1.02 : 0.96) +
      (level === "severe" ? 0.16 : level === "high" ? 0.1 : level === "moderate" ? 0.05 : 0) +
      (selected ? 0.06 : 0);

    vehicles.push({
      id: `${port.portCd}-${i}`,
      portCd: port.portCd,
      kind,
      direction,
      from: lane.from,
      to: lane.to,
      progress,
      speed,
      headingDeg: lane.heading,
      scale,
      glow,
      queued,
      selected,
      muted: false,
    });
  }

  return { portCd: port.portCd, lanes, vehicles };
}

/* ── Zoom / priority gating ───────────────────────────────────────────────── */

function isPriorityPort(snap: PortTrafficSnapshot, port: PortSeed, selected: boolean): boolean {
  return (
    selected ||
    snap.congestionLevel === "severe" ||
    snap.congestionLevel === "high" ||
    port.baselinePriority === "tier1"
  );
}

function portRenderable(
  port: PortSeed,
  snap: PortTrafficSnapshot,
  ctx: TrafficSceneContext,
  selected: boolean
): boolean {
  if (snap.isReal !== true) return false;
  if (!ctx.passesFilter(snap)) return false;
  if (ctx.zoom < ZOOM_VEHICLES_MIN) return false;
  if (ctx.zoom < ZOOM_PRIORITY_ONLY) return isPriorityPort(snap, port, selected);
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
      if (!portRenderable(port, snap, ctx, selected)) return null;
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
