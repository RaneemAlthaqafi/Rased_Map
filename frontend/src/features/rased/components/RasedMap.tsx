"use client";

import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useI18n } from "@/lib/i18n/context";
import type { PortSeed } from "../data/ports";
import type { CongestionFilter, PortTrafficSnapshot } from "../types";
import { congestionFilterMatches } from "../lib/congestion";
import { congestionColor, congestionText } from "../lib/format";

interface RasedMapProps {
  ports: PortSeed[];
  snapshots: PortTrafficSnapshot[];
  selectedPortCd: string | null;
  onPortSelect: (cd: string | null) => void;
  /** When not "all", non-matching ports are dimmed and omitted from the heatmap/vehicles. */
  congestionFilter: CongestionFilter;
  /** Bumps to trigger an explicit fly-home (from the panel's reset button). */
  resetToken?: number;
  /** Called whenever the map theme toggles so the shell can sync. */
  onThemeChange?: (theme: "dark" | "light") => void;
}

type BasemapTheme = "dark" | "light";
type MarkerEntry = {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  marker: any;
  hoverCleanup?: () => void;
};
type MapPaddingOptions = {
  paddingTopLeft: [number, number];
  paddingBottomRight: [number, number];
};
type NationalFrameMode = "fit" | "fly";

const SA_CENTER: [number, number] = [24.5, 45.5];
/** Fallback only; normal national framing uses live operational port bounds. */
const SA_ZOOM = 5.2;
const NATIONAL_BOUNDS_PAD_RATIO = 0.045;
const MAP_TOP_PADDING = 58;
const MAP_BOTTOM_PADDING = 92;
const MAP_DEFAULT_SIDE_PADDING = 54;
const MAP_CONTROL_SIDE_PADDING = 88;
const MAP_EDGE_GUTTER = 24;
const SIDE_PANEL_SELECTOR = ".rased-panel-slot, .rased-day-panel";

function isWideFrame(width: number, height: number): boolean {
  return (width >= 2400 && height >= 900) || width * height >= 2_700_000;
}

function isExecutiveFrame(width: number, height: number): boolean {
  return height >= 1500 && (width >= 3300 || width * height >= 5_200_000);
}

function nationalMaxZoomForSize(width: number, height: number): number {
  if (isExecutiveFrame(width, height)) return 7.05;
  if (isWideFrame(width, height)) return 6.95;
  if (width >= 1800 && height >= 900) return 6.7;
  return 6.45;
}

function nationalMinZoomForSize(width: number, height: number): number {
  if (isExecutiveFrame(width, height)) return 5.75;
  if (isWideFrame(width, height)) return 5.58;
  if (width >= 1800 && height >= 900) return 5.35;
  return 5.05;
}

function selectedPortMinZoomForSize(width: number, height: number): number {
  if (isExecutiveFrame(width, height)) return 6.55;
  if (isWideFrame(width, height)) return 6.4;
  if (width >= 2100 && height >= 1000) return 6.2;
  return 5.95;
}

function selectedPortMaxZoomForSize(width: number, height: number): number {
  if (isWideFrame(width, height)) return 7.35;
  if (width >= 2100 && height >= 1000) return 7.15;
  return 7;
}

const BASEMAPS: Record<BasemapTheme, { url: string; subdomains: string; attribution: string }> = {
  dark: {
    url: "https://{s}.basemaps.cartocdn.com/dark_nolabels/{z}/{x}/{y}{r}.png",
    subdomains: "abcd",
    attribution:
      '&copy; <a href="https://www.openstreetmap.org/copyright">OSM</a> &copy; <a href="https://carto.com/attributions">CARTO</a>',
  },
  light: {
    url: "https://{s}.basemaps.cartocdn.com/light_nolabels/{z}/{x}/{y}{r}.png",
    subdomains: "abcd",
    attribution:
      '&copy; <a href="https://www.openstreetmap.org/copyright">OSM</a> &copy; <a href="https://carto.com/attributions">CARTO</a>',
  },
};

const HEAT_GRADIENT_DARK = {
  0.0: "rgba(79, 187, 189, 0.0)",
  0.25: "rgba(79, 187, 189, 0.55)",
  0.5: "rgba(9, 150, 212, 0.75)",
  0.7: "rgba(250, 187, 51, 0.85)",
  0.9: "rgba(232, 74, 65, 0.95)",
  1.0: "rgba(232, 74, 65, 1)",
};
const HEAT_GRADIENT_LIGHT = {
  0.0: "rgba(79, 187, 189, 0.0)",
  0.25: "rgba(79, 187, 189, 0.45)",
  0.5: "rgba(9, 150, 212, 0.65)",
  0.7: "rgba(250, 187, 51, 0.80)",
  0.9: "rgba(232, 74, 65, 0.90)",
  1.0: "rgba(232, 74, 65, 1)",
};

const CUSTOM_LABELS: Array<{ lat: number; lng: number; ar: string; en: string; size?: number; faint?: boolean }> = [
  { lat: 31.9, lng: 35.2, ar: "فلسطين", en: "Palestine", size: 13 },
  { lat: 31.5, lng: 38.6, ar: "الأردن", en: "Jordan", size: 12, faint: true },
  { lat: 33.0, lng: 44.0, ar: "العراق", en: "Iraq", size: 12, faint: true },
  { lat: 29.35, lng: 47.6, ar: "الكويت", en: "Kuwait", size: 12, faint: true },
  { lat: 26.1, lng: 50.6, ar: "البحرين", en: "Bahrain", size: 11, faint: true },
  { lat: 25.3, lng: 51.2, ar: "قطر", en: "Qatar", size: 12, faint: true },
  { lat: 23.9, lng: 54.4, ar: "الإمارات", en: "UAE", size: 12, faint: true },
  { lat: 21.0, lng: 57.2, ar: "عُمان", en: "Oman", size: 12, faint: true },
  { lat: 15.5, lng: 44.0, ar: "اليمن", en: "Yemen", size: 12, faint: true },
  { lat: 24.7, lng: 46.6, ar: "الرياض", en: "Riyadh", size: 12 },
];

function tierSize(priority: PortSeed["baselinePriority"]) {
  switch (priority) {
    case "tier1": return { core: 11, ring: 18 };
    case "tier2": return { core: 9, ring: 14 };
    case "tier3": return { core: 7, ring: 11 };
  }
}

function heatSpreadKm(
  priority: PortSeed["baselinePriority"],
  level: PortTrafficSnapshot["congestionLevel"]
): number {
  const base = priority === "tier1" ? 28 : priority === "tier2" ? 22 : 16;
  const factor =
    level === "severe" ? 1.55 :
    level === "high" ? 1.3 :
    level === "moderate" ? 1.1 : 0.92;
  return base * factor;
}

function buildHeatPoints(
  port: PortSeed,
  snap: PortTrafficSnapshot | undefined
): [number, number, number][] {
  const intensity = snap ? snap.heatIntensity : 0.26;
  const level = snap?.congestionLevel ?? "low";
  const spreadKm = heatSpreadKm(port.baselinePriority, level);
  const kmLat = 1 / 111;
  const kmLng = 1 / (111 * Math.max(0.35, Math.cos((port.latitude * Math.PI) / 180)));
  const spreadLat = spreadKm * kmLat;
  const spreadLng = spreadKm * kmLng;

  const halo: Array<[number, number, number]> = [
    [0, 0, 1.0],
    [0.95, 0, 0.84],
    [-0.95, 0, 0.8],
    [0, 0.95, 0.74],
    [0, -0.95, 0.74],
    [0.7, 0.7, 0.6],
    [-0.7, 0.7, 0.56],
    [0.7, -0.7, 0.56],
    [-0.7, -0.7, 0.52],
  ];

  return halo.map(([latMul, lngMul, weight]) => [
    port.latitude + spreadLat * latMul,
    port.longitude + spreadLng * lngMul,
    Math.min(1, intensity * weight),
  ]);
}

function vehicleVisualCap(priority: PortSeed["baselinePriority"]): number {
  switch (priority) {
    case "tier1": return 14;
    case "tier2": return 10;
    case "tier3": return 7;
  }
}

function vehicleTargetCount(port: PortSeed, snap: PortTrafficSnapshot): number {
  const totalFlow = snap.inboundVehicles + snap.outboundVehicles;
  // Trucks are temporarily off, so bump car counts ~40% to keep roads lively.
  const base = port.baselinePriority === "tier1" ? 4 : port.baselinePriority === "tier2" ? 3 : 2;
  const levelBoost =
    snap.congestionLevel === "severe" ? 8 :
    snap.congestionLevel === "high" ? 6 :
    snap.congestionLevel === "moderate" ? 3 : 1;
  const flowBoost = Math.min(
    port.baselinePriority === "tier1" ? 7 : port.baselinePriority === "tier2" ? 5 : 4,
    Math.round(totalFlow / (port.baselinePriority === "tier1" ? 260 : 180))
  );

  return Math.min(
    vehicleVisualCap(port.baselinePriority) + 2,
    Math.max(snap.activeVehicleVisuals, base + levelBoost + flowBoost)
  );
}

function vehicleGlow(level: PortTrafficSnapshot["congestionLevel"], theme: BasemapTheme): string {
  if (level === "severe") return theme === "dark" ? "rgba(232, 74, 65, 0.74)" : "rgba(232, 74, 65, 0.38)";
  if (level === "high") return theme === "dark" ? "rgba(250, 187, 51, 0.72)" : "rgba(250, 187, 51, 0.34)";
  if (level === "moderate") return theme === "dark" ? "rgba(9, 150, 212, 0.68)" : "rgba(9, 150, 212, 0.3)";
  return theme === "dark" ? "rgba(79, 187, 189, 0.66)" : "rgba(79, 187, 189, 0.28)";
}

function vehicleScale(kind: "car" | "truck", level: PortTrafficSnapshot["congestionLevel"]): number {
  const base = kind === "truck" ? 1.06 : 0.96;
  const boost =
    level === "severe" ? 0.22 :
    level === "high" ? 0.16 :
    level === "moderate" ? 0.08 : 0;
  return base + boost;
}

function moveByKm(lat: number, lng: number, bearing: number, km: number): [number, number] {
  const kmLat = 1 / 111;
  const kmLng = 1 / (111 * Math.max(0.35, Math.cos((lat * Math.PI) / 180)));
  return [
    lat + Math.cos(bearing) * km * kmLat,
    lng + Math.sin(bearing) * km * kmLng,
  ];
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function lerp(from: number, to: number, progress: number): number {
  return from + (to - from) * progress;
}

function zoomVisualProgress(zoom: number): number {
  return clamp01((zoom - 5.6) / 2.8);
}

function heatVisualsForZoom(zoom: number): { radius: number; blur: number; minOpacity: number } {
  const progress = zoomVisualProgress(zoom);
  return {
    radius: Math.round(lerp(82, 40, progress)),
    blur: Math.round(lerp(62, 24, progress)),
    minOpacity: lerp(0.34, 0.66, progress),
  };
}

function trafficVisualsForZoom(zoom: number): {
  countScale: number;
  laneSpreadScale: number;
  lengthScale: number;
  lineWeightScale: number;
  lineOpacityBoost: number;
  maxLanesPerDirection: number;
  iconSizeCar: number;
  iconSizeTruck: number;
} {
  const progress = zoomVisualProgress(zoom);
  return {
    countScale: lerp(0.34, 0.96, progress),
    laneSpreadScale: lerp(1.18, 0.98, progress),
    lengthScale: lerp(2.7, 0.92, progress),
    lineWeightScale: lerp(0.94, 1.04, progress),
    lineOpacityBoost: lerp(0.92, 1.0, progress),
    maxLanesPerDirection: zoom >= 8 ? 3 : zoom >= 6.6 ? 2 : 1,
    iconSizeCar: Math.round(lerp(40, 23, progress)),
    iconSizeTruck: Math.round(lerp(36, 30, progress)),
  };
}

function buildPortMarkerHtml(
  port: PortSeed,
  snap: PortTrafficSnapshot | undefined,
  isSelected: boolean,
  theme: BasemapTheme,
  lang: "ar" | "en"
): string {
  // Ports with no real data (no snapshot, or snapshot built from simulation
  // because the upload didn't cover this port) render in muted gray so the
  // user can tell at a glance which crossings actually have intelligence.
  // Treat "isReal undefined" the same as "false" — that's the case where the
  // snapshot was generated by the simulator (no PortSummary entry from the
  // backend), e.g. Rub' al Khali / Jadidat Arar that lack predictions.
  const noData = !snap || snap.isReal !== true;
  const c = noData
    ? { bg: "#7a8597", fg: "#fff", ring: "rgba(122,133,151,0.35)" }
    : congestionColor((snap as PortTrafficSnapshot).congestionLevel);
  const t = tierSize(port.baselinePriority);
  const coreSize = isSelected ? t.core + 2 : t.core;
  const ringSize = isSelected ? t.ring + 4 : t.ring;
  const labelBg = theme === "dark" ? "rgba(10, 18, 36, 0.82)" : "rgba(255, 255, 255, 0.92)";
  const labelBorder = theme === "dark" ? "rgba(255,255,255,0.08)" : "rgba(10,18,36,0.08)";
  const labelColor = theme === "dark" ? "#e7edf7" : "#0a1224";
  const labelShadow = theme === "dark" ? "0 1px 2px rgba(0,0,0,0.8)" : "none";
  const name = lang === "ar" ? port.nameAr : port.nameEn;

  return `
    <div class="rased-port ${isSelected ? "is-selected" : ""}" data-theme="${theme}">
      <div class="rased-port-ring" style="--ring:${c.bg};--size:${ringSize}px"></div>
      <div class="rased-port-core" style="--core:${c.bg};--size:${coreSize}px;--shadow:${c.ring}"></div>
      <div class="rased-port-label" style="background:${labelBg};border-color:${labelBorder};color:${labelColor};text-shadow:${labelShadow}" dir="${lang === "ar" ? "rtl" : "ltr"}">${name}</div>
    </div>
  `;
}

function buildHoverHtml(
  port: PortSeed,
  snap: PortTrafficSnapshot | undefined,
  lang: "ar" | "en"
): string {
  const isAr = lang === "ar";
  if (!snap) return `<div class="rased-tip" dir="${isAr ? "rtl" : "ltr"}">${isAr ? port.nameAr : port.nameEn}</div>`;
  if (snap.isReal !== true) {
    return `
      <div class="rased-tip" dir="${isAr ? "rtl" : "ltr"}">
        <div class="rased-tip-name">${isAr ? port.nameAr : port.nameEn}</div>
        <div class="rased-tip-row" style="color:#9bb5cc">${isAr ? "بيانات غير كافية لهذا المنفذ" : "Insufficient data for this port"}</div>
      </div>
    `;
  }
  const c = congestionColor(snap.congestionLevel);
  const label = congestionText(snap.congestionLevel, lang);
  const locale = isAr ? "ar-SA" : "en-US";
  const fmt = (n: number) => n.toLocaleString(locale);

  // Labels
  const lblPredicted = isAr ? "متوقّع" : "Predicted";
  const lblActual = isAr ? "فعلي" : "Actual";
  const lblPassengers = isAr ? "مسافرون" : "Passengers";
  const lblCargo = isAr ? "شحن" : "Cargo";
  const lblToday = isAr ? "اليوم" : "Today";
  const lblSimulated = isAr ? "بيانات تجريبية" : "Simulated";

  // Predicted today (always shown)
  const predRows = `
    <div class="rased-tip-line">
      <span class="rased-tip-line-key">${lblPassengers}</span>
      <span class="rased-tip-line-val">${fmt(snap.passengers)}</span>
    </div>
    <div class="rased-tip-line">
      <span class="rased-tip-line-key">${lblCargo}</span>
      <span class="rased-tip-line-val">${fmt(snap.trucks)}</span>
    </div>`;

  // Actual today (only if uploaded actuals cover today)
  const hasActPax = snap.todayActualPassengers != null && snap.todayActualPassengers > 0;
  const hasActCrg = snap.todayActualCargo != null && snap.todayActualCargo > 0;
  const actRows = (hasActPax || hasActCrg) ? `
    <div class="rased-tip-section-head">${lblActual} · ${lblToday}</div>
    ${hasActPax ? `<div class="rased-tip-line">
      <span class="rased-tip-line-key">${lblPassengers}</span>
      <span class="rased-tip-line-val">${fmt(Math.round(snap.todayActualPassengers as number))}</span>
    </div>` : ""}
    ${hasActCrg ? `<div class="rased-tip-line">
      <span class="rased-tip-line-key">${lblCargo}</span>
      <span class="rased-tip-line-val">${fmt(Math.round(snap.todayActualCargo as number))}</span>
    </div>` : ""}` : "";

  // Note: by this point we already returned early if isReal === false, so no
  // simulated badge is needed here. The early-exit branch handles that case.
  void lblSimulated;

  return `
    <div class="rased-tip" dir="${isAr ? "rtl" : "ltr"}">
      <div class="rased-tip-name">${isAr ? port.nameAr : port.nameEn}</div>
      <div class="rased-tip-row">
        <span class="rased-tip-dot" style="background:${c.bg};box-shadow:0 0 6px ${c.ring}"></span>
        <span>${label}</span>
      </div>
      <div class="rased-tip-section-head">${lblPredicted} · ${lblToday}</div>
      ${predRows}
      ${actRows}
    </div>
  `;
}

/** Compass bearing (radians; 0 = north) from port to Riyadh. Used so the
 *  animated vehicles appear to travel along an inland-facing corridor. */
function bearingToRiyadh(port: PortSeed): number {
  const RIYADH = { lat: 24.7, lng: 46.6 };
  const φ1 = (port.latitude * Math.PI) / 180;
  const φ2 = (RIYADH.lat * Math.PI) / 180;
  const Δλ = ((RIYADH.lng - port.longitude) * Math.PI) / 180;
  const y = Math.sin(Δλ) * Math.cos(φ2);
  const x = Math.cos(φ1) * Math.sin(φ2) - Math.sin(φ1) * Math.cos(φ2) * Math.cos(Δλ);
  return Math.atan2(y, x);
}

function RasedMapInner({ ports, snapshots, selectedPortCd, onPortSelect, congestionFilter, resetToken, onThemeChange }: RasedMapProps) {
  const { lang } = useI18n();
  const wrapRef = useRef<HTMLDivElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const hoverTooltipRef = useRef<HTMLDivElement>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const mapRef = useRef<any>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const leafletRef = useRef<any>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const tileLayerRef = useRef<any>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const heatLayerRef = useRef<any>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const markersRef = useRef<Map<string, MarkerEntry>>(new Map());
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const vehicleLayerRef = useRef<any>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const labelLayerRef = useRef<any>(null);
  const selectedRef = useRef<string | null>(null);
  const rafRef = useRef<number | null>(null);
  const invalidateFrameRef = useRef<number | null>(null);
  const invalidateTimerRefs = useRef<number[]>([]);
  const nationalFrameRef = useRef<number | null>(null);
  const nationalFrameTimerRefs = useRef<number[]>([]);
  const didInitialNationalFrameRef = useRef(false);
  const selectedFocusTimerRef = useRef<number | null>(null);
  const [ready, setReady] = useState(false);
  const [theme, setTheme] = useState<BasemapTheme>("dark");
  const [currentZoom, setCurrentZoom] = useState(SA_ZOOM);
  const heatVisibilityFrameRef = useRef<number | null>(null);
  const heatDetachedDuringMoveRef = useRef(false);

  const hideHoverTooltip = useCallback(() => {
    const tooltipEl = hoverTooltipRef.current;
    if (!tooltipEl) return;
    tooltipEl.style.display = "none";
    tooltipEl.innerHTML = "";
  }, []);

  const placeHoverTooltip = useCallback((event: MouseEvent, html: string) => {
    const wrapEl = wrapRef.current;
    const tooltipEl = hoverTooltipRef.current;
    if (!wrapEl || !tooltipEl) return;

    if (tooltipEl.innerHTML !== html) {
      tooltipEl.innerHTML = html;
    }
    tooltipEl.style.display = "block";

    const rect = wrapEl.getBoundingClientRect();
    const contentEl = tooltipEl.firstElementChild as HTMLElement | null;
    const tipWidth = contentEl?.offsetWidth ?? 0;
    const tipHeight = contentEl?.offsetHeight ?? 0;
    const pad = 16;

    let x = event.clientX - rect.left;
    let y = event.clientY - rect.top;

    if (tipWidth) {
      const half = tipWidth / 2;
      x = Math.min(Math.max(x, half + pad), rect.width - half - pad);
    }
    if (tipHeight) {
      y = Math.max(y, tipHeight + 18);
    }

    tooltipEl.style.left = `${Math.round(x)}px`;
    tooltipEl.style.top = `${Math.round(y)}px`;
  }, []);

  const setHeatCanvasVisible = useCallback((visible: boolean) => {
    const canvas = heatLayerRef.current?._canvas as HTMLCanvasElement | undefined;
    if (!canvas) return;
    canvas.style.opacity = visible ? "1" : "0";
    canvas.style.visibility = visible ? "visible" : "hidden";
    canvas.style.display = visible ? "block" : "none";
  }, []);

  const detachHeatLayer = useCallback(() => {
    const heat = heatLayerRef.current;
    const map = mapRef.current;
    if (!heat || !map) {
      setHeatCanvasVisible(false);
      return;
    }
    if (map.hasLayer(heat)) {
      map.removeLayer(heat);
      heatDetachedDuringMoveRef.current = true;
    }
    setHeatCanvasVisible(false);
  }, [setHeatCanvasVisible]);

  const refreshHeatCanvas = useCallback(() => {
    const heat = heatLayerRef.current;
    const map = mapRef.current;
    if (!heat || !map) return;
    if (heatDetachedDuringMoveRef.current && !map.hasLayer(heat)) {
      heat.addTo(map);
      heatDetachedDuringMoveRef.current = false;
    }
    heat._reset?.();
    heat.redraw?.();
    setHeatCanvasVisible(true);
  }, [setHeatCanvasVisible]);

  const clearInvalidatePasses = useCallback(() => {
    if (typeof window === "undefined") return;
    if (invalidateFrameRef.current !== null) {
      window.cancelAnimationFrame(invalidateFrameRef.current);
      invalidateFrameRef.current = null;
    }
    invalidateTimerRefs.current.forEach((timer) => window.clearTimeout(timer));
    invalidateTimerRefs.current = [];
  }, []);

  const scheduleInvalidate = useCallback((includeSettlingPasses = false) => {
    if (typeof window === "undefined") return;

    const run = () => {
      const map = mapRef.current;
      if (!map) return;
      map.invalidateSize({ pan: false, debounceMoveend: true });
      refreshHeatCanvas();
    };

    if (invalidateFrameRef.current !== null) {
      window.cancelAnimationFrame(invalidateFrameRef.current);
    }
    invalidateFrameRef.current = window.requestAnimationFrame(() => {
      run();
      invalidateFrameRef.current = null;
    });

    invalidateTimerRefs.current.forEach((timer) => window.clearTimeout(timer));
    invalidateTimerRefs.current = includeSettlingPasses
      ? [140, 340].map((delay) => window.setTimeout(run, delay))
      : [];
  }, [refreshHeatCanvas]);

  const measureMapPadding = useCallback((): MapPaddingOptions => {
    const controlsOnLeft = lang === "ar";
    let left = controlsOnLeft ? MAP_CONTROL_SIDE_PADDING : MAP_DEFAULT_SIDE_PADDING;
    let right = controlsOnLeft ? MAP_DEFAULT_SIDE_PADDING : MAP_CONTROL_SIDE_PADDING;
    let top = MAP_TOP_PADDING;
    let bottom = MAP_BOTTOM_PADDING;

    const containerEl = containerRef.current;
    const rootEl = wrapRef.current?.parentElement ?? wrapRef.current;
    if (!containerEl || !rootEl || typeof window === "undefined") {
      return {
        paddingTopLeft: [left, top],
        paddingBottomRight: [right, bottom],
      };
    }

    const mapRect = containerEl.getBoundingClientRect();
    const maxHorizontalPadding = Math.max(MAP_EDGE_GUTTER, mapRect.width * 0.44);
    const maxVerticalPadding = Math.max(MAP_EDGE_GUTTER, mapRect.height * 0.42);

    rootEl.querySelectorAll<HTMLElement>(SIDE_PANEL_SELECTOR).forEach((panelEl) => {
      const style = window.getComputedStyle(panelEl);
      if (style.display === "none" || style.visibility === "hidden") return;

      const panelRect = panelEl.getBoundingClientRect();
      const overlapWidth = Math.min(panelRect.right, mapRect.right) - Math.max(panelRect.left, mapRect.left);
      const overlapHeight = Math.min(panelRect.bottom, mapRect.bottom) - Math.max(panelRect.top, mapRect.top);
      if (overlapWidth <= 4 || overlapHeight <= 4) return;

      const panelCenterX = panelRect.left + panelRect.width / 2;
      const mapCenterX = mapRect.left + mapRect.width / 2;
      if (panelCenterX < mapCenterX) {
        left = Math.max(left, panelRect.right - mapRect.left + MAP_EDGE_GUTTER);
      } else {
        right = Math.max(right, mapRect.right - panelRect.left + MAP_EDGE_GUTTER);
      }

      if (overlapWidth > mapRect.width * 0.55) {
        if (panelRect.top <= mapRect.top + MAP_EDGE_GUTTER) {
          top = Math.max(top, panelRect.bottom - mapRect.top + MAP_EDGE_GUTTER);
        }
        if (panelRect.bottom >= mapRect.bottom - MAP_EDGE_GUTTER) {
          bottom = Math.max(bottom, mapRect.bottom - panelRect.top + MAP_EDGE_GUTTER);
        }
      }
    });

    left = Math.min(left, maxHorizontalPadding);
    right = Math.min(right, maxHorizontalPadding);
    top = Math.min(top, maxVerticalPadding);
    bottom = Math.min(bottom, maxVerticalPadding);

    return {
      paddingTopLeft: [Math.round(left), Math.round(top)],
      paddingBottomRight: [Math.round(right), Math.round(bottom)],
    };
  }, [lang]);

  const getOperationalPortBounds = useCallback(() => {
    const L = leafletRef.current;
    if (!L) return null;

    const points = ports
      .filter((port) => Number.isFinite(port.latitude) && Number.isFinite(port.longitude))
      .map((port) => [port.latitude, port.longitude] as [number, number]);

    if (points.length === 0) return null;
    const bounds = L.latLngBounds(points);
    return points.length > 1 ? bounds.pad(NATIONAL_BOUNDS_PAD_RATIO) : bounds;
  }, [ports]);

  const frameNationalView = useCallback((mode: NationalFrameMode = "fit") => {
    const map = mapRef.current;
    if (!map) return;

    scheduleInvalidate(mode === "fly");
    map.stop?.();

    const mapRect = containerRef.current?.getBoundingClientRect();
    const maxZoom = mapRect ? nationalMaxZoomForSize(mapRect.width, mapRect.height) : 6.7;
    const minVisualZoom = mapRect ? nationalMinZoomForSize(mapRect.width, mapRect.height) : 5.2;
    const bounds = getOperationalPortBounds();

    if (!bounds) {
      if (mode === "fly") {
        map.flyTo(SA_CENTER, SA_ZOOM, { duration: 0.5, easeLinearity: 0.35 });
      } else {
        map.setView(SA_CENTER, SA_ZOOM);
      }
      return;
    }

    const padding = measureMapPadding();
    if (mode === "fly" && typeof map.flyToBounds === "function") {
      map.flyToBounds(bounds, {
        ...padding,
        maxZoom,
        duration: 0.55,
        easeLinearity: 0.35,
      });
      return;
    }

    map.fitBounds(bounds, {
      ...padding,
      maxZoom,
      animate: false,
    });

    // fitBounds is excellent for keeping all ports visible, but on wide
    // executive screens it can settle too far out and make the dashboard feel
    // tiny. Keep a modest visual zoom floor, then pan back toward the port
    // bounds so the national view stays operational rather than decorative.
    const currentZoom = map.getZoom();
    const targetZoom = Math.min(maxZoom, Math.max(currentZoom, minVisualZoom));
    if (targetZoom > currentZoom + 0.02) {
      map.setView(bounds.getCenter(), targetZoom, { animate: false });
      if (typeof map.panInsideBounds === "function") {
        map.panInsideBounds(bounds, {
          ...padding,
          animate: false,
        });
      }
    }
  }, [getOperationalPortBounds, measureMapPadding, scheduleInvalidate]);

  const clearNationalFramePasses = useCallback(() => {
    if (typeof window === "undefined") return;
    if (nationalFrameRef.current !== null) {
      window.cancelAnimationFrame(nationalFrameRef.current);
      nationalFrameRef.current = null;
    }
    nationalFrameTimerRefs.current.forEach((timer) => window.clearTimeout(timer));
    nationalFrameTimerRefs.current = [];
  }, []);

  const queueNationalFrame = useCallback((mode: NationalFrameMode = "fit", includeSettlingPasses = false) => {
    if (typeof window === "undefined") {
      frameNationalView(mode);
      return;
    }

    clearNationalFramePasses();
    nationalFrameRef.current = window.requestAnimationFrame(() => {
      frameNationalView(mode);
      nationalFrameRef.current = null;
    });

    nationalFrameTimerRefs.current = includeSettlingPasses
      ? (mode === "fly" ? [660] : [180, 420]).map((delay) =>
          window.setTimeout(() => frameNationalView("fit"), delay)
        )
      : [];
  }, [clearNationalFramePasses, frameNationalView]);

  const keepLatLngVisible = useCallback((latlng: [number, number], animate = false) => {
    const map = mapRef.current;
    if (!map || typeof map.panInside !== "function") return;
    map.panInside(latlng, {
      ...measureMapPadding(),
      animate,
      duration: animate ? 0.24 : undefined,
    });
  }, [measureMapPadding]);

  useEffect(() => {
    selectedRef.current = selectedPortCd;
  }, [selectedPortCd]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    (async () => {
      const L = await import("leaflet");
      await import("leaflet.heat");
      leafletRef.current = L.default || L;
      setReady(true);
    })();
  }, []);

  // Init map once
  useEffect(() => {
    if (!ready || !containerRef.current || mapRef.current) return;
    const L = leafletRef.current;
    const map = L.map(containerRef.current, {
      center: SA_CENTER,
      zoom: SA_ZOOM,
      zoomSnap: 0.1,
      zoomDelta: 0.5,
      zoomControl: false,
      attributionControl: false,
      preferCanvas: true,
      minZoom: 4.5,
      maxZoom: 12,
      worldCopyJump: false,
      zoomAnimation: true,
      fadeAnimation: true,
    });

    const base = BASEMAPS[theme];
    const tile = L.tileLayer(base.url, {
      subdomains: base.subdomains,
      attribution: base.attribution,
      maxZoom: 19,
      updateWhenIdle: true,
      keepBuffer: 4,
    }).addTo(map);
    tileLayerRef.current = tile;

    // Zoom is rendered as custom JSX buttons (see below) so it can flip
    // sides based on RTL/LTR and stay clear of the panel + bottom strip.
    L.control.attribution({ position: "bottomleft", prefix: false }).addTo(map).addAttribution(base.attribution);

    // Country labels are rebuilt by a dedicated lang-aware effect below.
    const countryLabelPane = map.createPane("rased-country-labels");
    countryLabelPane.style.zIndex = "460";
    countryLabelPane.style.pointerEvents = "none";
    labelLayerRef.current = L.layerGroup().addTo(map);

    vehicleLayerRef.current = L.layerGroup().addTo(map);

    mapRef.current = map;
    setCurrentZoom(map.getZoom());

    map.on("click", () => {
      hideHoverTooltip();
      onPortSelect(null);
    });
    map.on("zoomend", () => {
      setCurrentZoom(map.getZoom());
    });
    map.on("movestart zoomstart", () => {
      if (heatVisibilityFrameRef.current) cancelAnimationFrame(heatVisibilityFrameRef.current);
      detachHeatLayer();
    });
    map.on("moveend zoomend resize", () => {
      if (heatVisibilityFrameRef.current) cancelAnimationFrame(heatVisibilityFrameRef.current);
      heatVisibilityFrameRef.current = requestAnimationFrame(() => {
        refreshHeatCanvas();
        heatVisibilityFrameRef.current = null;
      });
    });

    scheduleInvalidate(true);

    let ro: ResizeObserver | null = null;
    if (containerRef.current && typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(() => scheduleInvalidate(false));
      ro.observe(containerRef.current);
    }

    return () => {
      ro?.disconnect();
      clearInvalidatePasses();
      clearNationalFramePasses();
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      if (heatVisibilityFrameRef.current) cancelAnimationFrame(heatVisibilityFrameRef.current);
      if (selectedFocusTimerRef.current !== null) {
        window.clearTimeout(selectedFocusTimerRef.current);
        selectedFocusTimerRef.current = null;
      }
      hideHoverTooltip();
      map.remove();
      mapRef.current = null;
      tileLayerRef.current = null;
      heatLayerRef.current = null;
      vehicleLayerRef.current = null;
      labelLayerRef.current = null;
      markersRef.current.forEach((entry) => entry.hoverCleanup?.());
      markersRef.current.clear();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, detachHeatLayer, refreshHeatCanvas, scheduleInvalidate, clearInvalidatePasses, clearNationalFramePasses]);

  useEffect(() => {
    if (!ready || didInitialNationalFrameRef.current || ports.length === 0 || !mapRef.current) return;
    didInitialNationalFrameRef.current = true;
    queueNationalFrame("fit", true);
  }, [ready, ports.length, queueNationalFrame]);

  useEffect(() => {
    if (!ready || !mapRef.current) return;
    scheduleInvalidate(true);
  }, [ready, scheduleInvalidate]);

  useEffect(() => {
    if (!ready || typeof window === "undefined") return;
    const rootEl = wrapRef.current?.parentElement;
    if (!rootEl) return;

    let panelResizeObserver: ResizeObserver | null = null;
    let selectedNudgeTimer: number | null = null;

    const queueSelectedNudge = () => {
      const selected = selectedRef.current;
      if (!selected) return;
      const port = ports.find((p) => p.portCd === selected);
      if (!port) return;

      if (selectedNudgeTimer !== null) {
        window.clearTimeout(selectedNudgeTimer);
      }
      selectedNudgeTimer = window.setTimeout(() => {
        keepLatLngVisible([port.latitude, port.longitude], true);
        selectedNudgeTimer = null;
      }, 360);
    };

    const observePanels = () => {
      panelResizeObserver?.disconnect();
      panelResizeObserver = null;
      if (typeof ResizeObserver === "undefined") return;

      panelResizeObserver = new ResizeObserver(() => {
        scheduleInvalidate(true);
        queueSelectedNudge();
      });
      rootEl.querySelectorAll<HTMLElement>(SIDE_PANEL_SELECTOR).forEach((panelEl) => {
        panelResizeObserver?.observe(panelEl);
      });
    };

    const handlePanelLayoutChange = () => {
      observePanels();
      scheduleInvalidate(true);
      queueSelectedNudge();
    };

    const mutationObserver = new MutationObserver((mutations) => {
      const changedPanelishLayout = mutations.some((mutation) => {
        const target = mutation.target;
        if (!(target instanceof Element)) return target === rootEl;
        if (mutation.type === "childList" && target === rootEl) return true;
        return Boolean(target.closest(SIDE_PANEL_SELECTOR));
      });
      if (changedPanelishLayout) handlePanelLayoutChange();
    });

    mutationObserver.observe(rootEl, {
      attributes: true,
      attributeFilter: ["class", "style", "dir"],
      childList: true,
      subtree: true,
    });
    rootEl.addEventListener("transitionend", handlePanelLayoutChange, true);
    observePanels();

    return () => {
      mutationObserver.disconnect();
      panelResizeObserver?.disconnect();
      rootEl.removeEventListener("transitionend", handlePanelLayoutChange, true);
      if (selectedNudgeTimer !== null) window.clearTimeout(selectedNudgeTimer);
    };
  }, [ready, ports, keepLatLngVisible, scheduleInvalidate]);

  // Swap basemap tiles on theme change — keep everything else alive
  useEffect(() => {
    const L = leafletRef.current;
    const map = mapRef.current;
    if (!L || !map || !tileLayerRef.current) return;
    const base = BASEMAPS[theme];
    map.removeLayer(tileLayerRef.current);
    const tile = L.tileLayer(base.url, {
      subdomains: base.subdomains,
      attribution: base.attribution,
      maxZoom: 19,
      updateWhenIdle: true,
      keepBuffer: 4,
    }).addTo(map);
    tile.bringToBack();
    tileLayerRef.current = tile;
    scheduleInvalidate(true);
  }, [theme, scheduleInvalidate]);

  // Country labels — rebuild on lang change so EN/AR text matches the UI.
  useEffect(() => {
    const L = leafletRef.current;
    const layer = labelLayerRef.current;
    if (!L || !layer) return;
    layer.clearLayers();
    CUSTOM_LABELS.forEach((lbl) => {
      const text = lang === "ar" ? lbl.ar : lbl.en;
      const icon = L.divIcon({
        className: "rased-country-label-wrap",
        html: `<div class="rased-country-label${lbl.faint ? " is-faint" : ""}" style="font-size:${(lbl.size ?? 12) * 1.2}px">${text}</div>`,
        iconSize: [80, 20],
        iconAnchor: [40, 10],
      });
      L.marker([lbl.lat, lbl.lng], {
        icon,
        pane: "rased-country-labels",
        interactive: false,
        keyboard: false,
      }).addTo(layer);
    });
  }, [lang, ready]);

  const snapByPort = useMemo(() => {
    const m = new Map<string, PortTrafficSnapshot>();
    snapshots.forEach((s) => m.set(s.portCd, s));
    return m;
  }, [snapshots]);

  // Heatmap
  useEffect(() => {
    const L = leafletRef.current;
    const map = mapRef.current;
    if (!L || !map) return;
    const heatVisuals = heatVisualsForZoom(currentZoom);
    const points: [number, number, number][] = ports.flatMap((p) => {
      const s = snapByPort.get(p.portCd);
      // Filter by the numeric score so the map matches the KPI number exactly.
      if (!congestionFilterMatches(congestionFilter, s)) return [];
      return buildHeatPoints(p, s);
    });
    const gradient = theme === "dark" ? HEAT_GRADIENT_DARK : HEAT_GRADIENT_LIGHT;
    const heatOpts = {
      radius: heatVisuals.radius,
      blur: heatVisuals.blur,
      max: 1.0,
      minOpacity: heatVisuals.minOpacity,
      maxZoom: 12,
      gradient,
    };

    // Guard: a previous ref may point to a heat layer whose internal _map got
    // detached (common with leaflet.heat after basemap swap or re-init).
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const existing: any = heatLayerRef.current;
    const stillAttached = existing && existing._map && map.hasLayer(existing);

    if (!stillAttached) {
      if (existing) {
        try { existing.remove(); } catch { /* ignore */ }
      }
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const heat = (L as any).heatLayer(points, heatOpts);
      heat.addTo(map);
      heatLayerRef.current = heat;
      return;
    }

    try {
      existing.setLatLngs(points);
      existing.setOptions(heatOpts);
    } catch {
      // Last-resort fallback: recreate the layer from scratch.
      try { existing.remove(); } catch { /* ignore */ }
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const heat = (L as any).heatLayer(points, heatOpts);
      heat.addTo(map);
      heatLayerRef.current = heat;
    }
  }, [ports, snapByPort, ready, theme, currentZoom, congestionFilter]);

  // Port markers
  useEffect(() => {
    const L = leafletRef.current;
    const map = mapRef.current;
    if (!L || !map) return;
    hideHoverTooltip();

    const existing = markersRef.current;
    const currentIds = new Set(ports.map((p) => p.portCd));
    existing.forEach((entry, id) => {
      if (!currentIds.has(id)) {
        entry.hoverCleanup?.();
        entry.marker.remove();
        existing.delete(id);
      }
    });

    ports.forEach((port) => {
      const snap = snapByPort.get(port.portCd);
      const isSel = port.portCd === selectedRef.current;
      const filteredOut = !congestionFilterMatches(congestionFilter, snap);
      const markerHtml = buildPortMarkerHtml(port, snap, isSel, theme, lang);
      const hoverHtml = buildHoverHtml(port, snap, lang);
      const icon = L.divIcon({
        className: `rased-port-wrap ${filteredOut ? "is-dimmed" : ""}`,
        html: markerHtml,
        iconSize: [26, 26],
        iconAnchor: [13, 13],
      });
      let entry = existing.get(port.portCd);
      let mk = entry?.marker;
      if (!mk) {
        mk = L.marker([port.latitude, port.longitude], {
          icon,
          zIndexOffset: port.baselinePriority === "tier1" ? 200 : port.baselinePriority === "tier2" ? 100 : 0,
          riseOnHover: true,
          opacity: filteredOut ? 0.22 : 1,
        });
        mk.on("click", (e: { originalEvent?: Event }) => {
          e.originalEvent?.stopPropagation?.();
          hideHoverTooltip();
          detachHeatLayer();
          onPortSelect(port.portCd);
        });
        mk.addTo(map);
        entry = { marker: mk };
        existing.set(port.portCd, entry);
      } else {
        mk.setIcon(icon);
        mk.setOpacity?.(filteredOut ? 0.22 : 1);
      }

      entry?.hoverCleanup?.();
      mk.unbindTooltip?.();

      const markerEl = mk.getElement?.() as HTMLElement | null;
      if (markerEl && entry) {
        const show = (event: MouseEvent) => placeHoverTooltip(event, hoverHtml);
        const move = (event: MouseEvent) => placeHoverTooltip(event, hoverHtml);
        const hide = () => hideHoverTooltip();

        markerEl.addEventListener("mouseenter", show);
        markerEl.addEventListener("mousemove", move);
        markerEl.addEventListener("mouseleave", hide);

        entry.hoverCleanup = () => {
          markerEl.removeEventListener("mouseenter", show);
          markerEl.removeEventListener("mousemove", move);
          markerEl.removeEventListener("mouseleave", hide);
        };
      }
    });
  }, [ports, snapByPort, lang, selectedPortCd, ready, theme, onPortSelect, hideHoverTooltip, placeHoverTooltip, detachHeatLayer, congestionFilter]);

  // Animated vehicles temporarily disabled until vehicle icons are finalised.
  // Flip this to `false` to re-enable the full corridor animation below.
  const VEHICLES_DISABLED = true;

  // Moving car/truck icons along a short inland-facing corridor per port.
  useEffect(() => {
    const vl = vehicleLayerRef.current;
    if (vl) vl.clearLayers();
    if (VEHICLES_DISABLED) return;
    const L = leafletRef.current;
    const map = mapRef.current;
    if (!L || !map || !vl) return;

    vl.clearLayers();

    type Vehicle = {
      port: PortSeed;
      kind: "car" | "truck";
      progress: number;
      speed: number;
      from: [number, number];
      to: [number, number];
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      marker: any;
    };

    const vehicles: Vehicle[] = [];
    const zoomVisuals = trafficVisualsForZoom(currentZoom);
    const overviewMode = currentZoom < 6.6;

    ports.forEach((port) => {
      const snap = snapByPort.get(port.portCd);
      if (!snap) return;
      // Skip ports that don't match the active congestion score band.
      if (!congestionFilterMatches(congestionFilter, snap)) return;
      const desiredCount = Math.max(1, Math.round(vehicleTargetCount(port, snap) * zoomVisuals.countScale));
      // Show busy multi-lane traffic at all zooms — at far zoom the longer
      // corridor gives room for many cars; close-zoom keeps realistic count.
      const overviewCount =
        snap.congestionLevel === "severe"
          ? 3
          : snap.congestionLevel === "high"
            ? 2
            : 1;
      const detailMinCount = currentZoom < 7.2 ? 2 : 1;
      const detailCap = vehicleVisualCap(port.baselinePriority) + 1;
      const count = overviewMode
        ? Math.min(overviewCount, Math.max(1, desiredCount))
        : Math.min(detailCap, Math.max(detailMinCount, desiredCount));
      const routeBearing = (port.corridorBearingDeg * Math.PI) / 180;
      const laneBearing = routeBearing + Math.PI / 2;
      const glow = vehicleGlow(snap.congestionLevel, theme);
      const laneLengthKm =
        (snap.congestionLevel === "severe" ? 14 :
        snap.congestionLevel === "high" ? 11.5 :
        snap.congestionLevel === "moderate" ? 8.6 : 6.8) * zoomVisuals.lengthScale * (overviewMode ? 1.28 : 1.14);
      const desiredLanesPerDirection =
        overviewMode ? 1 :
        snap.congestionLevel === "severe" ? 3 :
        snap.congestionLevel === "high" ? 2 :
        snap.congestionLevel === "moderate" ? 2 : 1;
      const lanesPerDirection = Math.min(desiredLanesPerDirection, zoomVisuals.maxLanesPerDirection);
      const bandOffsetKm = overviewMode ? 0.18 : 1.04 * zoomVisuals.laneSpreadScale;
      const laneGapKm = overviewMode ? 0 : 0.7 * zoomVisuals.laneSpreadScale;
      const totalFlow = Math.max(1, snap.inboundVehicles + snap.outboundVehicles);
      const outboundShare = snap.outboundVehicles / totalFlow;
      const overviewDirection: "forward" | "reverse" = outboundShare >= 0.5 ? "forward" : "reverse";
      const activeDirections: Array<"forward" | "reverse"> = overviewMode ? [overviewDirection] : ["forward", "reverse"];
      // Trucks temporarily disabled — only cars shown until a better
      // truck icon is available. Re-enable by restoring truckShare.
      const laneDefs: Array<{ from: [number, number]; to: [number, number]; direction: "forward" | "reverse"; rotationDeg: number; laneKey: string; }> = [];

      for (const direction of activeDirections) {
        const bandSign = direction === "forward" ? 1 : -1;
        for (let laneIndex = 0; laneIndex < lanesPerDirection; laneIndex++) {
          const laneDelta = (laneIndex - (lanesPerDirection - 1) / 2) * laneGapKm;
          const laneOffsetKm = bandSign * bandOffsetKm + laneDelta;
          const [laneCenterLat, laneCenterLng] = moveByKm(port.latitude, port.longitude, laneBearing, laneOffsetKm);
          const trackStart = moveByKm(laneCenterLat, laneCenterLng, routeBearing, -laneLengthKm / 2);
          const trackEnd = moveByKm(laneCenterLat, laneCenterLng, routeBearing, laneLengthKm / 2);
          const from: [number, number] = direction === "forward" ? trackStart : trackEnd;
          const to: [number, number] = direction === "forward" ? trackEnd : trackStart;
          const rotationDeg = (((direction === "forward" ? routeBearing : routeBearing + Math.PI) * 180) / Math.PI);

          L.polyline([trackStart, trackEnd], {
            color: glow,
            weight:
              (snap.congestionLevel === "severe"
                ? 2.8
                : snap.congestionLevel === "high"
                  ? 2.4
                  : 2.1) * zoomVisuals.lineWeightScale,
            opacity:
              (snap.congestionLevel === "severe"
                ? 0.34
                : snap.congestionLevel === "high"
                  ? 0.28
                  : 0.2) * zoomVisuals.lineOpacityBoost,
            lineCap: "round",
            dashArray: overviewMode ? undefined : direction === "forward" ? "14 12" : "9 11",
            interactive: false,
          }).addTo(vl);

          laneDefs.push({
            from,
            to,
            direction,
            rotationDeg,
            laneKey: `${direction}-${laneIndex}`,
          });
        }
      }

      const laneVehicleCounts = new Map<string, number>();
      laneDefs.forEach((lane) => laneVehicleCounts.set(lane.laneKey, 0));

      for (let i = 0; i < count; i++) {
        const directionPick: "forward" | "reverse" = overviewMode
          ? overviewDirection
          : i < Math.round(count * outboundShare)
            ? "forward"
            : "reverse";
        const directionLanes = laneDefs.filter((lane) => lane.direction === directionPick);
        const lane = directionLanes[i % directionLanes.length];
        const slot = laneVehicleCounts.get(lane.laneKey) ?? 0;
        laneVehicleCounts.set(lane.laneKey, slot + 1);

        const lanePopulation = Math.max(1, Math.ceil(count / laneDefs.length));
        const spreadPadding = overviewMode ? 0.17 : 0.14;
        const usableSpan = 1 - spreadPadding * 2;
        const slotProgress = lanePopulation === 1 ? 0.5 : (slot + 0.5) / lanePopulation;
        const jitter = (i % 2 === 0 ? -1 : 1) * (overviewMode ? 0.014 : 0.01);
        const progress = clamp01(spreadPadding + slotProgress * usableSpan + jitter);
        const kind = "car" as const;
        const scale = vehicleScale(kind, snap.congestionLevel) + (overviewMode ? 0.06 : 0);
        const pulseDelay = `${((i % 7) * 0.14).toFixed(2)}s`;
        const iconFrameSize = overviewMode ? zoomVisuals.iconSizeCar + 2 : zoomVisuals.iconSizeCar;
        const html = `
          <div
            class="rased-vehicle-icon ${kind}${overviewMode ? " is-overview" : ""}"
            data-theme="${theme}"
            style="--rotation:${lane.rotationDeg}deg;--vehicle-glow:${glow};--vehicle-scale:${scale};--pulse-delay:${pulseDelay}"
          >
            <img class="rased-vehicle-img" src="/icons/car.svg" alt="" draggable="false" aria-hidden="true" />
          </div>
        `;
        const icon = L.divIcon({
          className: "rased-vehicle-wrap",
          html,
          iconSize: [iconFrameSize, iconFrameSize],
          iconAnchor: [iconFrameSize / 2, iconFrameSize / 2],
        });
        const startLat = lane.from[0] + (lane.to[0] - lane.from[0]) * progress;
        const startLng = lane.from[1] + (lane.to[1] - lane.from[1]) * progress;
        const m = L.marker([startLat, startLng], { icon, interactive: false, keyboard: false }).addTo(vl);

        vehicles.push({
          port,
          kind,
          progress,
          speed:
            (((0.00138 +
              (snap.congestionLevel === "severe" ? 0.00028 : snap.congestionLevel === "high" ? 0.00018 : 0.00008)) *
              (overviewMode ? 1.18 : 1)) +
              Math.random() * 0.00012),
          from: lane.from,
          to: lane.to,
          marker: m,
        });
      }
    });

    const tick = () => {
      for (const v of vehicles) {
        v.progress = (v.progress + v.speed) % 1;
        const lat = v.from[0] + (v.to[0] - v.from[0]) * v.progress;
        const lng = v.from[1] + (v.to[1] - v.from[1]) * v.progress;
        v.marker.setLatLng([lat, lng]);
      }
      rafRef.current = requestAnimationFrame(tick);
    };
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = requestAnimationFrame(tick);

    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    };
  }, [ports, snapByPort, ready, theme, currentZoom, congestionFilter]);

  // Gentle pan when a port is selected — don't fly in aggressively.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !selectedPortCd) return;
    const p = ports.find((x) => x.portCd === selectedPortCd);
    if (!p) return;
    detachHeatLayer();
    scheduleInvalidate(true);
    // Keep the user's current zoom unless it is too far out for the current
    // display density. Large executive monitors and zoomed-out browser sessions
    // otherwise make the selected-port experience look like a tiny overview.
    const currentZoom = map.getZoom();
    const mapRect = containerRef.current?.getBoundingClientRect();
    const minZoom = mapRect ? selectedPortMinZoomForSize(mapRect.width, mapRect.height) : 6.05;
    const maxZoom = mapRect ? selectedPortMaxZoomForSize(mapRect.width, mapRect.height) : 7;
    const targetZoom = Math.min(Math.max(currentZoom, minZoom), maxZoom);
    const selectedLatLng: [number, number] = [p.latitude, p.longitude];
    map.flyTo(selectedLatLng, targetZoom, {
      duration: 0.4,
      easeLinearity: 0.35,
    });
    if (typeof window !== "undefined") {
      if (selectedFocusTimerRef.current !== null) {
        window.clearTimeout(selectedFocusTimerRef.current);
      }
      selectedFocusTimerRef.current = window.setTimeout(() => {
        keepLatLngVisible(selectedLatLng, true);
        selectedFocusTimerRef.current = null;
      }, 460);
    }
    return () => {
      if (typeof window !== "undefined" && selectedFocusTimerRef.current !== null) {
        window.clearTimeout(selectedFocusTimerRef.current);
        selectedFocusTimerRef.current = null;
      }
    };
  }, [selectedPortCd, ports, detachHeatLayer, keepLatLngVisible, scheduleInvalidate]);

  const reset = useCallback(() => {
    const map = mapRef.current;
    if (!map) return;
    detachHeatLayer();
    onPortSelect(null);
    queueNationalFrame("fly", true);
  }, [onPortSelect, detachHeatLayer, queueNationalFrame]);

  // External reset trigger (e.g. from the panel's reset button).
  const initialResetTokenRef = useRef(resetToken);
  useEffect(() => {
    if (resetToken === undefined) return;
    if (resetToken === initialResetTokenRef.current) return;
    const map = mapRef.current;
    if (!map) return;
    detachHeatLayer();
    queueNationalFrame("fly", true);
  }, [resetToken, detachHeatLayer, queueNationalFrame]);

  const toggleTheme = useCallback(() => {
    setTheme((t) => {
      const next = t === "dark" ? "light" : "dark";
      onThemeChange?.(next);
      return next;
    });
  }, [onThemeChange]);

  const zoomIn = useCallback(() => {
    mapRef.current?.zoomIn();
  }, []);
  const zoomOut = useCallback(() => {
    mapRef.current?.zoomOut();
  }, []);

  return (
    <div ref={wrapRef} className={`rased-map-wrap rased-theme-${theme}`}>
      <div ref={containerRef} className="rased-map" />
      <div ref={hoverTooltipRef} className="rased-cursor-tooltip" aria-hidden="true" />
      <div className="rased-map-controls">
        <button type="button" className="rased-map-btn" onClick={toggleTheme} title={lang === "ar" ? "تبديل السمة" : "Toggle theme"}>
          {theme === "dark" ? (
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41" />
            </svg>
          ) : (
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
            </svg>
          )}
        </button>
        <button type="button" className="rased-map-btn" onClick={reset} title={lang === "ar" ? "إعادة العرض" : "Reset view"}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
            <path d="M3 3v5h5" />
          </svg>
        </button>
      </div>
      <MapClockWidget lang={lang === "ar" ? "ar" : "en"} />

      {/* Zoom controls: bottom-left in RTL (Arabic), bottom-right in LTR.
          Sits above the bottom strip so it never overlaps content. */}
      <div className={`rased-zoom rased-zoom-${lang === "ar" ? "ar" : "en"}`}>
        <button type="button" className="rased-zoom-btn" onClick={zoomIn} aria-label={lang === "ar" ? "تكبير" : "Zoom in"}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
            <line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" />
          </svg>
        </button>
        <div className="rased-zoom-sep" />
        <button type="button" className="rased-zoom-btn" onClick={zoomOut} aria-label={lang === "ar" ? "تصغير" : "Zoom out"}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
            <line x1="5" y1="12" x2="19" y2="12" />
          </svg>
        </button>
      </div>
      {!ready && (
        <div className="rased-map-loading">
          <div className="rased-spinner" />
        </div>
      )}
    </div>
  );
}

export const RasedMap = memo(RasedMapInner);

/* ── Map clock widget — replaces the old congestion-level legend ──────────── */
const AR_WEEKDAY_LONG = ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];
const EN_WEEKDAY_LONG = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

function MapClockWidget({ lang }: { lang: "ar" | "en" }) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 30000);
    return () => clearInterval(id);
  }, []);
  const isAr = lang === "ar";
  const timeStr = now.toLocaleTimeString(isAr ? "ar-SA" : "en-US", { hour: "2-digit", minute: "2-digit" });
  const dayStr = isAr ? AR_WEEKDAY_LONG[now.getDay()] : EN_WEEKDAY_LONG[now.getDay()];
  const dateStr = now.toLocaleDateString(isAr ? "ar-SA-u-ca-gregory" : "en-US", {
    day: "numeric", month: "long", year: "numeric",
  });
  return (
    <div className="rased-map-clock" dir={isAr ? "rtl" : "ltr"}>
      <span className="rased-map-clock-time">{timeStr}</span>
      <span className="rased-map-clock-sub">{dayStr}</span>
      <span className="rased-map-clock-date">{dateStr}</span>
    </div>
  );
}
