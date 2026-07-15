"use client";

/**
 * Development QA preview for the Rased traffic vehicle system.
 *
 * Renders the Chequered Ink sprite markers across every kind, theme, congestion
 * level, size, state, and direction, plus a "Traffic Placement Preview" that
 * exercises the real deterministic scene builder for representative ports.
 *
 * This is a visual flow simulation — markers represent sampled traffic, never a
 * one-to-one mapping of real vehicles.
 */

import { useMemo, useState } from "react";
import type { PortSeed } from "../data/ports";
import type { CongestionLevel, PortTrafficSnapshot } from "../types";
import {
  buildRasedVehicleHtml,
  FLEET_HEADINGS,
  type RasedVehicleDesignOptions,
  type RasedVehicleKind,
} from "../lib/rasedVehicleDesign";
import {
  buildTrafficScenes,
  type PortTrafficScene,
} from "../lib/rasedTrafficScene";

type Theme = "dark" | "light";

const KINDS: RasedVehicleKind[] = ["car", "truck", "van"];
const LEVELS: CongestionLevel[] = ["low", "moderate", "high", "severe"];
const SIZES = [24, 32, 40, 48];

const GLOW_BY_LEVEL: Record<CongestionLevel, string> = {
  low: "rgba(79, 187, 189, 0.7)",
  moderate: "rgba(9, 150, 212, 0.72)",
  high: "rgba(250, 187, 51, 0.74)",
  severe: "rgba(232, 74, 65, 0.78)",
};

function themeBg(theme: Theme): string {
  return theme === "dark" ? "#0a1224" : "#e9eef5";
}

/** One sprite marker rendered the same way the map builds it. */
function VehicleChip({
  options,
  size = 48,
  label,
}: {
  options: RasedVehicleDesignOptions;
  size?: number;
  label?: string;
}) {
  const html = useMemo(() => buildRasedVehicleHtml(options), [options]);
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 4 }}>
      <div
        style={{
          width: size,
          height: size,
          background: themeBg(options.theme),
          borderRadius: 8,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          boxShadow: "inset 0 0 0 1px rgba(255,255,255,0.06)",
        }}
      >
        <div style={{ width: size, height: size, position: "relative" }} dangerouslySetInnerHTML={{ __html: html }} />
      </div>
      {label ? <span style={{ fontSize: 10, color: "#7f8aa3" }}>{label}</span> : null}
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section style={{ marginBottom: 36 }}>
      <h2 style={{ fontSize: 15, fontWeight: 700, color: "#0996d4", margin: "0 0 12px", letterSpacing: 0.2 }}>{title}</h2>
      {children}
    </section>
  );
}

function Row({ children }: { children: React.ReactNode }) {
  return <div style={{ display: "flex", flexWrap: "wrap", gap: 16, alignItems: "flex-end" }}>{children}</div>;
}

/* ── Synthetic ports / snapshots for the placement preview ─────────────────── */

function makePort(over: Partial<PortSeed> & { portCd: string }): PortSeed {
  return {
    portCd: over.portCd,
    nameAr: over.nameAr ?? "منفذ",
    nameEn: over.nameEn ?? "Port",
    latitude: over.latitude ?? 24.5,
    longitude: over.longitude ?? 45.5,
    regionHint: "",
    regionHintEn: "",
    corridorType: "east_gulf",
    baselinePriority: over.baselinePriority ?? "tier1",
    passengerBias: over.passengerBias ?? 0.6,
    truckBias: over.truckBias ?? 0.4,
    corridorBearingDeg: over.corridorBearingDeg ?? 45,
    historicalDailyBaseline: 800,
  };
}

function makeSnap(portCd: string, level: CongestionLevel, over: Partial<PortTrafficSnapshot> = {}): PortTrafficSnapshot {
  const score = level === "severe" ? 88 : level === "high" ? 68 : level === "moderate" ? 45 : 20;
  return {
    portCd,
    timestamp: "2026-01-01T00:00:00Z",
    inboundVehicles: over.inboundVehicles ?? 600,
    outboundVehicles: over.outboundVehicles ?? 600,
    passengers: over.passengers ?? 4000,
    cars: over.cars ?? 700,
    trucks: over.trucks ?? 300,
    congestionScore: over.congestionScore ?? score,
    congestionLevel: level,
    heatIntensity: 0.6,
    activeVehicleVisuals: 8,
    lastUpdatedAt: "2026-01-01T00:00:00Z",
    isReal: true,
    ...over,
  };
}

/** Project a scene's lat/lng vehicles + lanes into a fixed schematic box. */
function PlacementBox({
  scene,
  port,
  theme,
  level = "moderate",
  width = 300,
  height = 200,
  title,
  subtitle,
}: {
  scene: PortTrafficScene | undefined;
  port: PortSeed;
  theme: Theme;
  level?: CongestionLevel;
  width?: number;
  height?: number;
  title: string;
  subtitle?: string;
}) {
  const pts: Array<[number, number]> = [];
  scene?.lanes.forEach((l) => { pts.push(l.from, l.to); });
  scene?.vehicles.forEach((v) => { pts.push(v.from, v.to); });
  if (pts.length === 0) pts.push([port.latitude, port.longitude]);

  const lats = pts.map((p) => p[0]);
  const lngs = pts.map((p) => p[1]);
  const minLat = Math.min(...lats), maxLat = Math.max(...lats);
  const minLng = Math.min(...lngs), maxLng = Math.max(...lngs);
  const pad = 28;
  const spanLat = Math.max(1e-6, maxLat - minLat);
  const spanLng = Math.max(1e-6, maxLng - minLng);

  // x grows east (lng), y grows south (so higher lat is toward the top).
  const px = (lng: number) => pad + ((lng - minLng) / spanLng) * (width - pad * 2);
  const py = (lat: number) => pad + ((maxLat - lat) / spanLat) * (height - pad * 2);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <div
        style={{
          width,
          height,
          position: "relative",
          background: themeBg(theme),
          borderRadius: 12,
          overflow: "hidden",
          boxShadow: "inset 0 0 0 1px rgba(255,255,255,0.06)",
        }}
      >
        <svg width={width} height={height} style={{ position: "absolute", inset: 0 }}>
          {scene?.lanes.map((lane) => (
            <line
              key={lane.id}
              x1={px(lane.from[1])} y1={py(lane.from[0])}
              x2={px(lane.to[1])} y2={py(lane.to[0])}
              stroke={lane.color}
              strokeWidth={lane.weight}
              strokeOpacity={lane.opacity}
              strokeDasharray={lane.dashArray}
              strokeLinecap="round"
            />
          ))}
          {/* Port marker at the corridor centre. */}
          <circle cx={px(port.longitude)} cy={py(port.latitude)} r={5} fill="#4FBBBD" stroke="#fff" strokeWidth={1.5} />
        </svg>
        {scene?.vehicles.map((v) => {
          const lat = v.from[0] + (v.to[0] - v.from[0]) * v.progress;
          const lng = v.from[1] + (v.to[1] - v.from[1]) * v.progress;
          const size = 30;
          const html = buildRasedVehicleHtml({
            kind: v.kind,
            rotationDeg: v.headingDeg,
            scale: v.scale,
            glow: v.glow,
            theme,
            congestionLevel: level,
            selected: v.selected,
            queued: v.queued,
          });
          return (
            <div
              key={v.id}
              title={`${v.kind} · ${v.direction}`}
              style={{
                position: "absolute",
                left: px(lng) - size / 2,
                top: py(lat) - size / 2,
                width: size,
                height: size,
              }}
              dangerouslySetInnerHTML={{ __html: html }}
            />
          );
        })}
      </div>
      <div style={{ display: "flex", flexDirection: "column" }}>
        <span style={{ fontSize: 12, fontWeight: 600, color: "#cdd6e6" }}>{title}</span>
        {subtitle ? <span style={{ fontSize: 11, color: "#7f8aa3" }}>{subtitle}</span> : null}
      </div>
    </div>
  );
}

function buildScene(
  port: PortSeed,
  snap: PortTrafficSnapshot,
  theme: Theme,
  opts: { zoom?: number; isMobile?: boolean; selected?: boolean } = {}
): PortTrafficScene | undefined {
  const snapByPort = new Map<string, PortTrafficSnapshot>([[port.portCd, snap]]);
  const { scenes } = buildTrafficScenes([port], snapByPort, {
    zoom: opts.zoom ?? 9,
    isMobile: opts.isMobile ?? false,
    theme,
    selectedPortCd: opts.selected ? port.portCd : null,
    reducedMotion: true, // static for the preview
    passesFilter: () => true,
  });
  return scenes[0];
}

export function VehicleQaPreview() {
  const [theme, setTheme] = useState<Theme>("dark");

  // Placement scenes (built once per theme).
  const placement = useMemo(() => {
    const byLevel = LEVELS.map((level) => {
      const port = makePort({ portCd: `lvl-${level}`, corridorBearingDeg: 45 });
      const snap = makeSnap(`lvl-${level}`, level);
      return { level, port, scene: buildScene(port, snap, theme) };
    });

    const paxPort = makePort({ portCd: "pax", passengerBias: 0.95, truckBias: 0.1, corridorBearingDeg: 90 });
    const paxScene = buildScene(paxPort, makeSnap("pax", "high", { cars: 950, trucks: 50, inboundVehicles: 400, outboundVehicles: 600 }), theme);

    const cargoPort = makePort({ portCd: "cargo", passengerBias: 0.25, truckBias: 0.9, corridorBearingDeg: 135 });
    const cargoScene = buildScene(cargoPort, makeSnap("cargo", "high", { cars: 120, trucks: 880, inboundVehicles: 700, outboundVehicles: 300 }), theme);

    const mixedPort = makePort({ portCd: "mixed", passengerBias: 0.55, truckBias: 0.5, corridorBearingDeg: 20 });
    const mixedScene = buildScene(mixedPort, makeSnap("mixed", "severe", { cars: 520, trucks: 480 }), theme);

    const selectedPort = makePort({ portCd: "sel", passengerBias: 0.7, truckBias: 0.4, corridorBearingDeg: 60 });
    const selectedScene = buildScene(selectedPort, makeSnap("sel", "high"), theme, { selected: true });

    const mobilePort = makePort({ portCd: "mob", corridorBearingDeg: 45 });
    const mobileScene = buildScene(mobilePort, makeSnap("mob", "severe"), theme, { isMobile: true });

    return { byLevel, paxPort, paxScene, cargoPort, cargoScene, mixedPort, mixedScene, selectedPort, selectedScene, mobilePort, mobileScene };
  }, [theme]);

  return (
    <div style={{ minHeight: "100vh", background: "#060c18", color: "#e7edf7", padding: "28px 32px", fontFamily: "system-ui, sans-serif" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 6 }}>
        <h1 style={{ fontSize: 20, fontWeight: 800, margin: 0 }}>Rased — Traffic Vehicle QA</h1>
        <button
          type="button"
          onClick={() => setTheme((t) => (t === "dark" ? "light" : "dark"))}
          style={{ background: "#13233f", color: "#e7edf7", border: "1px solid rgba(255,255,255,0.12)", borderRadius: 8, padding: "6px 14px", cursor: "pointer", fontSize: 13 }}
        >
          Theme: {theme}
        </button>
      </div>

      {/* Data-honesty note */}
      <div
        style={{
          margin: "0 0 28px",
          padding: "10px 14px",
          background: "rgba(9,150,212,0.12)",
          border: "1px solid rgba(9,150,212,0.3)",
          borderRadius: 10,
          fontSize: 13,
          lineHeight: 1.6,
        }}
      >
        <div dir="rtl">محاكاة بصرية للتدفق — لا تمثل كل مركبة بشكل فردي</div>
        <div style={{ color: "#9bb5cc" }}>Visual flow simulation — vehicles represent sampled traffic</div>
      </div>

      <Section title="Sprites — kind × theme (Chequered Ink 3D Cars)">
        <Row>
          {(["dark", "light"] as Theme[]).map((th) =>
            KINDS.map((kind) => (
              <VehicleChip
                key={`${th}-${kind}`}
                size={48}
                label={`${kind} · ${th}`}
                options={{ kind, rotationDeg: 45, scale: 1, glow: GLOW_BY_LEVEL.moderate, theme: th, congestionLevel: "moderate" }}
              />
            ))
          )}
        </Row>
      </Section>

      <Section title="Congestion levels (glow / underlight only — body never recolored)">
        <Row>
          {LEVELS.map((level) => (
            <VehicleChip
              key={level}
              size={48}
              label={level}
              options={{ kind: "car", rotationDeg: 45, scale: 1, glow: GLOW_BY_LEVEL[level], theme, congestionLevel: level }}
            />
          ))}
        </Row>
      </Section>

      <Section title="Sizes (24 / 32 / 40 / 48)">
        <Row>
          {SIZES.map((s) => (
            <VehicleChip
              key={s}
              size={s}
              label={`${s}px`}
              options={{ kind: "car", rotationDeg: 45, scale: 1, glow: GLOW_BY_LEVEL.high, theme, congestionLevel: "high" }}
            />
          ))}
        </Row>
      </Section>

      <Section title="States — default / selected / muted / queued">
        <Row>
          <VehicleChip size={48} label="default" options={{ kind: "car", rotationDeg: 45, scale: 1, glow: GLOW_BY_LEVEL.high, theme, congestionLevel: "high" }} />
          <VehicleChip size={48} label="selected" options={{ kind: "car", rotationDeg: 45, scale: 1, glow: GLOW_BY_LEVEL.high, theme, congestionLevel: "high", selected: true }} />
          <VehicleChip size={48} label="muted" options={{ kind: "car", rotationDeg: 45, scale: 1, glow: GLOW_BY_LEVEL.high, theme, congestionLevel: "high", muted: true }} />
          <VehicleChip size={48} label="queued" options={{ kind: "truck", rotationDeg: 45, scale: 1, glow: GLOW_BY_LEVEL.severe, theme, congestionLevel: "severe", queued: true }} />
        </Row>
      </Section>

      <Section title={`Directional frames — ${FLEET_HEADINGS.length} headings (car)`}>
        <Row>
          {FLEET_HEADINGS.map((h) => (
            <VehicleChip
              key={h}
              size={44}
              label={`${h}°`}
              options={{ kind: "car", rotationDeg: h, scale: 1, glow: GLOW_BY_LEVEL.moderate, theme, congestionLevel: "moderate" }}
            />
          ))}
        </Row>
      </Section>

      <Section title="Traffic Placement Preview">
        <div style={{ display: "flex", flexWrap: "wrap", gap: 24 }}>
          {placement.byLevel.map(({ level, port, scene }) => (
            <PlacementBox
              key={level}
              scene={scene}
              port={port}
              theme={theme}
              level={level}
              title={`${level} congestion`}
              subtitle={`${scene?.vehicles.length ?? 0} vehicles · inbound + outbound bands`}
            />
          ))}
          <PlacementBox scene={placement.paxScene} port={placement.paxPort} theme={theme} level="high" title="Passenger-heavy" subtitle="cars dominate" />
          <PlacementBox scene={placement.cargoScene} port={placement.cargoPort} theme={theme} level="high" title="Cargo-heavy" subtitle="trucks dominate" />
          <PlacementBox scene={placement.mixedScene} port={placement.mixedPort} theme={theme} level="severe" title="Mixed flow" subtitle="cars + trucks + occasional van" />
          <PlacementBox scene={placement.selectedScene} port={placement.selectedPort} theme={theme} level="high" title="Selected port" subtitle="boosted lane clarity" />
          <PlacementBox scene={placement.mobileScene} port={placement.mobilePort} theme={theme} level="severe" title="Mobile density" subtitle="severe, capped for small screens" />
        </div>
      </Section>
    </div>
  );
}
