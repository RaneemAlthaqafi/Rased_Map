"use client";

import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useI18n } from "@/lib/i18n/context";
import type { PortSeed } from "../data/ports";
import type { CongestionFilter, PortTrafficSnapshot } from "../types";
import { congestionFilterMatches } from "../lib/congestion";
import { congestionColor, congestionText } from "../lib/format";
import { buildRasedVehicleHtml } from "../lib/rasedVehicleDesign";
import { buildTrafficScenes, vehiclePixelSize, type TrafficVehicle } from "../lib/rasedTrafficScene";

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
  /** When set, the map's theme is controlled by the shell instead of its own
      internal toggle — used by embedded instances (e.g. the day-mode dashboard
      cell) so they never drift from the shell theme. Hides the in-map toggle. */
  themeOverride?: "dark" | "light";
  /** "focus" disables the background-click deselect so an embedded map can't
      tear down the dashboard that hosts it. Defaults to "full". */
  interactionMode?: "full" | "focus";
  /** Optional selected-port zoom floor for embedded focus maps. */
  focusZoom?: number;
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

// Temporary switch: hide the moving traffic vehicles + lanes on the map while
// keeping the heatmap and port markers. Set to true to bring traffic back.
const TRAFFIC_VEHICLES_ENABLED = false;

const SA_CENTER: [number, number] = [24.5, 45.5];
/** Fallback only; normal national framing uses live operational port bounds. */
const SA_ZOOM = 5.2;
const NATIONAL_BOUNDS_PAD_RATIO = 0.045;
const MAP_TOP_PADDING = 58;
const MAP_BOTTOM_PADDING = 92;
const MAP_DEFAULT_SIDE_PADDING = 54;
const MAP_CONTROL_SIDE_PADDING = 88;
const MAP_EDGE_GUTTER = 24;
const SIDE_PANEL_SELECTOR = ".rased-panel-slot, .rased-context-left-rail";

let didPatchHeatCanvasReadback = false;

function ensureHeatCanvasReadbackHint() {
  if (didPatchHeatCanvasReadback || typeof window === "undefined" || typeof HTMLCanvasElement === "undefined") return;
  didPatchHeatCanvasReadback = true;
  const proto = HTMLCanvasElement.prototype;
  const originalGetContext = proto.getContext;
  if (!originalGetContext) return;

  // leaflet.heat reads pixels repeatedly while drawing the heat kernel. Passing
  // this hint at context creation avoids Chrome's noisy readback warning.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (proto as any).getContext = function patchedRasedGetContext(type: string, options?: unknown) {
    if (type !== "2d") {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      return (originalGetContext as any).call(this, type, options);
    }
    const opts =
      options && typeof options === "object"
        ? { willReadFrequently: true, ...(options as Record<string, unknown>) }
        : { willReadFrequently: true };
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return (originalGetContext as any).call(this, type, opts);
  };
}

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

const tileBasePath = (process.env.NEXT_PUBLIC_RASED_BASE_PATH ?? "").replace(/\/+$/, "");
const BASEMAPS: Record<BasemapTheme, { url: string; subdomains: string; attribution: string }> = {
  dark: {
    url: `${tileBasePath}/api/map-tiles/dark/{z}/{x}/{y}{r}.png`,
    subdomains: "abcd",
    attribution:
      '&copy; <a href="https://www.openstreetmap.org/copyright">OSM</a> &copy; <a href="https://carto.com/attributions">CARTO</a>',
  },
  light: {
    url: `${tileBasePath}/api/map-tiles/light/{z}/{x}/{y}{r}.png`,
    subdomains: "abcd",
    attribution:
      '&copy; <a href="https://www.openstreetmap.org/copyright">OSM</a> &copy; <a href="https://carto.com/attributions">CARTO</a>',
  },
};

// Calm, theme-matched ramp (no loud orange): teal (low) → cyan (medium) →
// purple (elevated) → red (high) → small white-hot core (severe). Severe shows
// only as a tight bright core, not a giant red blob.
// Classic congestion ramp, wide-gap for at-a-glance reading: faint teal (low,
// lets the basemap through) → amber (moderate) → orange → red (high+severe,
// close) → white-hot core. Distinct low/moderate, warm high+severe.
// More opaque/vivid than before so the colour itself reads clearly (esp. red),
// while the transparent tail keeps the basemap visible around the edges.
const HEAT_GRADIENT_DARK = {
  0.0: "rgba(79, 187, 189, 0.0)",
  0.32: "rgba(79, 187, 189, 0.55)", // low — teal (clearly visible)
  0.52: "rgba(244, 182, 60, 0.84)", // moderate — amber
  0.72: "rgba(244, 113, 58, 0.95)", // high — orange
  0.88: "rgba(234, 58, 78, 1.0)",   // severe — solid red
  1.0: "rgba(255, 255, 255, 1.0)",  // hottest — white core
};
const HEAT_GRADIENT_LIGHT = {
  0.0: "rgba(79, 187, 189, 0.0)",
  0.32: "rgba(79, 187, 189, 0.5)",
  0.52: "rgba(244, 182, 60, 0.78)",
  0.72: "rgba(244, 113, 58, 0.9)",
  0.88: "rgba(234, 58, 78, 0.98)",
  1.0: "rgba(255, 255, 255, 1.0)",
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
  const base = priority === "tier1" ? 26 : priority === "tier2" ? 20 : 15;
  // Size scales hard with congestion ("the more congested, the bigger").
  const factor =
    level === "severe" ? 1.9 :
    level === "high" ? 1.42 :
    level === "moderate" ? 1.02 : 0.7;
  return base * factor;
}

/**
 * Heat intensity = operational pressure, NOT raw size. The old value
 * (`heatIntensity` = totalDaily / maxVolume) made big-but-flowing ports look
 * hot. Lead with the congestion score so a congested crossing runs hot and a
 * large free-flowing one stays cool; volume only nudges it.
 */
function computeHeatIntensity(snap: PortTrafficSnapshot | undefined): number {
  if (!snap) return 0.22;
  const congestion = clamp01(snap.congestionScore / 100);
  const volume = clamp01(snap.heatIntensity);
  // Span the FULL ramp by congestion so the colour itself reads the load:
  // a calm port lands in clear teal (~0.4) and a severe one reaches red/white
  // (~1.0). Volume only nudges. The floor keeps calm ports visible under the
  // bigger, softer blob (more blur dilutes a single point more).
  return clamp01(0.32 + congestion * 0.82 + volume * 0.05);
}

function buildHeatPoints(
  port: PortSeed,
  snap: PortTrafficSnapshot | undefined,
  intensity: number,
): [number, number, number][] {
  const level = snap?.congestionLevel ?? "low";
  const kmLat = 1 / 111;
  const kmLng = 1 / (111 * Math.max(0.35, Math.cos((port.latitude * Math.PI) / 180)));

  // ONE strong centre point per port → the colour maps cleanly to the port's
  // intensity (low = teal … severe = red/white) with no halo over-accumulation
  // washing it out.
  const pts: Array<[number, number, number]> = [[port.latitude, port.longitude, intensity]];

  // Busier ports get a ring at the SAME intensity, which saturates to the same
  // colour over a wider area → a bigger blob of that colour (not a faint halo).
  // Calm ports stay a single small dot. This is what makes congested ports read
  // as bigger AND redder at a glance.
  const ringN = level === "severe" ? 8 : level === "high" ? 6 : level === "moderate" ? 4 : 0;
  if (ringN > 0) {
    const spread = heatSpreadKm(port.baselinePriority, level);
    const ringKm = spread * (level === "severe" ? 0.62 : level === "high" ? 0.52 : 0.4);
    const offset = ringN === 4 ? Math.PI / 4 : 0;
    for (let i = 0; i < ringN; i++) {
      const a = (i / ringN) * Math.PI * 2 + offset;
      pts.push([
        port.latitude + ringKm * kmLat * Math.sin(a),
        port.longitude + ringKm * kmLng * Math.cos(a),
        intensity,
      ]);
    }
  }
  return pts;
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
  // Tighter radius + less blur than before → defined concentrations with a
  // readable hot core, rather than a soft wash that hides the basemap. Lower
  // minOpacity keeps the map visible under low/medium heat.
  // Big, soft blobs (the look that read better) — the clean single-point colour
  // mapping below keeps each blob the colour of its port's congestion, so big
  // no longer means a washed-out teal blanket.
  return {
    radius: Math.round(lerp(74, 42, progress)),
    blur: Math.round(lerp(36, 17, progress)),
    minOpacity: lerp(0.12, 0.3, progress),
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
  const level = noData ? "nodata" : (snap as PortTrafficSnapshot).congestionLevel;
  const t = tierSize(port.baselinePriority);
  const coreSize = isSelected ? t.core + 2 : t.core;
  const ringSize = isSelected ? t.ring + 4 : t.ring;
  const labelBg = theme === "dark" ? "rgba(10, 18, 36, 0.82)" : "rgba(255, 255, 255, 0.92)";
  const labelBorder = theme === "dark" ? "rgba(255,255,255,0.08)" : "rgba(10,18,36,0.08)";
  const labelColor = theme === "dark" ? "#e7edf7" : "#0a1224";
  const labelShadow = theme === "dark" ? "0 1px 2px rgba(0,0,0,0.8)" : "none";
  const name = lang === "ar" ? port.nameAr : port.nameEn;

  return `
    <div class="rased-port lvl-${level} ${isSelected ? "is-selected" : ""}" data-theme="${theme}">
      <span class="rased-port-pulse" style="--c:${c.bg}"></span>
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
  // Numbers use Latin digits + comma platform-wide, regardless of language.
  const fmt = (n: number) => n.toLocaleString("en-US");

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

function RasedMapInner({ ports, snapshots, selectedPortCd, onPortSelect, congestionFilter, resetToken, onThemeChange, themeOverride, interactionMode = "full", focusZoom }: RasedMapProps) {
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
  const glowLayerRef = useRef<any>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const markersRef = useRef<Map<string, MarkerEntry>>(new Map());
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const laneLayerRef = useRef<any>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const vehicleLayerRef = useRef<any>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const labelLayerRef = useRef<any>(null);
  const selectedRef = useRef<string | null>(null);
  const rafRef = useRef<number | null>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const vehicleAnimRef = useRef<{ vehicles: Array<{ data: TrafficVehicle; marker: any }>; last: number } | null>(null);
  const invalidateFrameRef = useRef<number | null>(null);
  const invalidateTimerRefs = useRef<number[]>([]);
  const nationalFrameRef = useRef<number | null>(null);
  const nationalFrameTimerRefs = useRef<number[]>([]);
  const didInitialNationalFrameRef = useRef(false);
  const selectedFocusTimerRef = useRef<number | null>(null);
  const heatLayoutTimerRefs = useRef<number[]>([]);
  const [ready, setReady] = useState(false);
  const [internalTheme, setInternalTheme] = useState<BasemapTheme>("dark");
  // Controlled when `themeOverride` is supplied (embedded instances), otherwise
  // the map owns its own theme via the in-map toggle. Every downstream read of
  // `theme` (basemap, markers, glow, wrap class) uses this effective value.
  const theme: BasemapTheme = themeOverride ?? internalTheme;
  // Read inside the once-registered map click handler so changing the prop
  // never re-creates the map. "focus" suppresses background-click deselect.
  const interactionModeRef = useRef(interactionMode);
  interactionModeRef.current = interactionMode;
  const [currentZoom, setCurrentZoom] = useState(SA_ZOOM);
  const [heatLayoutToken, setHeatLayoutToken] = useState(0);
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

  const mapHasDrawableSize = useCallback(() => {
    const map = mapRef.current;
    const el = containerRef.current;
    const mapSize = map?.getSize?.();
    const rect = el?.getBoundingClientRect?.();
    const width = Math.max(Number(mapSize?.x ?? 0), Number(rect?.width ?? 0));
    const height = Math.max(Number(mapSize?.y ?? 0), Number(rect?.height ?? 0));
    return width > 0 && height > 0;
  }, []);

  const queueHeatLayoutRetry = useCallback(() => {
    if (typeof window === "undefined") return;
    heatLayoutTimerRefs.current.forEach((timer) => window.clearTimeout(timer));
    heatLayoutTimerRefs.current = [80, 220, 520].map((delay) =>
      window.setTimeout(() => {
        mapRef.current?.invalidateSize?.({ pan: false, debounceMoveend: true });
        setHeatLayoutToken((token) => token + 1);
      }, delay),
    );
  }, []);

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const hardenHeatLayer = useCallback((heat: any) => {
    if (!heat || heat.__rasedHardened) return heat;
    heat.__rasedHardened = true;

    const originalRedraw = typeof heat.redraw === "function" ? heat.redraw.bind(heat) : null;
    const originalReset = typeof heat._reset === "function" ? heat._reset.bind(heat) : null;
    const originalInternalRedraw = typeof heat._redraw === "function" ? heat._redraw.bind(heat) : null;
    const originalOnRemove = typeof heat.onRemove === "function" ? heat.onRemove.bind(heat) : null;

    const cancelPendingFrame = () => {
      if (typeof window === "undefined" || !heat._frame) return;
      window.cancelAnimationFrame(heat._frame);
      heat._frame = null;
    };

    const isLive = () => {
      const map = mapRef.current;
      return !!heat._map && !!map && heat._map === map && mapHasDrawableSize();
    };

    heat.redraw = (...args: unknown[]) => {
      if (!isLive()) {
        cancelPendingFrame();
        return heat;
      }
      try {
        return originalRedraw?.(...args) ?? heat;
      } catch {
        cancelPendingFrame();
        return heat;
      }
    };

    heat._reset = (...args: unknown[]) => {
      if (!isLive()) {
        cancelPendingFrame();
        return;
      }
      try {
        return originalReset?.(...args);
      } catch {
        cancelPendingFrame();
      }
    };

    heat._redraw = (...args: unknown[]) => {
      if (!isLive()) {
        cancelPendingFrame();
        return;
      }
      try {
        return originalInternalRedraw?.(...args);
      } catch {
        cancelPendingFrame();
      }
    };

    heat.onRemove = (...args: unknown[]) => {
      cancelPendingFrame();
      try {
        return originalOnRemove?.(...args);
      } catch {
        return undefined;
      }
    };

    return heat;
  }, [mapHasDrawableSize]);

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
    if (!mapHasDrawableSize()) {
      setHeatCanvasVisible(false);
      queueHeatLayoutRetry();
      return;
    }
    try {
      if (heatDetachedDuringMoveRef.current && !map.hasLayer(heat)) {
        heat.addTo(map);
        heatDetachedDuringMoveRef.current = false;
      }
      heat._reset?.();
      heat.redraw?.();
      setHeatCanvasVisible(true);
    } catch {
      try {
        if (map.hasLayer(heat)) map.removeLayer(heat);
      } catch { /* ignore */ }
      heatDetachedDuringMoveRef.current = true;
      setHeatCanvasVisible(false);
      queueHeatLayoutRetry();
    }
  }, [mapHasDrawableSize, queueHeatLayoutRetry, setHeatCanvasVisible]);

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
      if (mapHasDrawableSize()) {
        refreshHeatCanvas();
      } else {
        setHeatCanvasVisible(false);
        queueHeatLayoutRetry();
      }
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
  }, [mapHasDrawableSize, queueHeatLayoutRetry, refreshHeatCanvas, setHeatCanvasVisible]);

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
      ensureHeatCanvasReadbackHint();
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

    // Congestion glow pane — soft per-port colour glows that ARE the heatmap
    // (replaces leaflet.heat, which can't render sparse points cleanly). Sits
    // just above the tiles, below everything else, and ignores pointer events.
    const glowPane = map.createPane("rased-heat-glow");
    glowPane.style.zIndex = "350";
    glowPane.style.pointerEvents = "none";
    glowLayerRef.current = L.layerGroup().addTo(map);

    // Dedicated traffic panes: lanes sit just above the heat overlay (z 400),
    // vehicles above the lanes but below port markers (z 600) and country labels
    // (z 460) so port markers + labels always stay readable on top.
    const lanePane = map.createPane("rased-traffic-lanes");
    lanePane.style.zIndex = "410";
    lanePane.style.pointerEvents = "none";
    const vehiclePane = map.createPane("rased-traffic-vehicles");
    vehiclePane.style.zIndex = "455";
    vehiclePane.style.pointerEvents = "none";

    // Country labels are rebuilt by a dedicated lang-aware effect below.
    const countryLabelPane = map.createPane("rased-country-labels");
    countryLabelPane.style.zIndex = "460";
    countryLabelPane.style.pointerEvents = "none";
    labelLayerRef.current = L.layerGroup().addTo(map);

    laneLayerRef.current = L.layerGroup().addTo(map);
    vehicleLayerRef.current = L.layerGroup().addTo(map);

    mapRef.current = map;
    setCurrentZoom(map.getZoom());

    map.on("click", () => {
      hideHoverTooltip();
      // Embedded "focus" maps must not deselect the port — that would tear down
      // the dashboard hosting them.
      if (interactionModeRef.current === "focus") return;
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
      heatLayoutTimerRefs.current.forEach((timer) => window.clearTimeout(timer));
      heatLayoutTimerRefs.current = [];
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      if (heatVisibilityFrameRef.current) cancelAnimationFrame(heatVisibilityFrameRef.current);
      if (selectedFocusTimerRef.current !== null) {
        window.clearTimeout(selectedFocusTimerRef.current);
        selectedFocusTimerRef.current = null;
      }
      hideHoverTooltip();
      const heat = heatLayerRef.current;
      if (heat) {
        try { heat.remove?.(); } catch { /* ignore */ }
      }
      map.remove();
      mapRef.current = null;
      tileLayerRef.current = null;
      heatLayerRef.current = null;
      laneLayerRef.current = null;
      vehicleLayerRef.current = null;
      glowLayerRef.current = null;
      vehicleAnimRef.current = null;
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

  // Congestion glow "heatmap" — one soft radial glow per port, coloured by its
  // congestion level and sized by it. Deterministic, unlike leaflet.heat (which
  // either over-accumulated to a wash or diluted to nothing with 11 sparse
  // points): a congested port is a big vivid red/orange glow, a calm one a small
  // soft teal glow — readable from the glow alone. Glows pan/zoom natively (DOM
  // markers), so no detach/redraw juggling.
  useEffect(() => {
    const L = leafletRef.current;
    const map = mapRef.current;
    const glowLayer = glowLayerRef.current;
    if (!L || !map || !glowLayer) return;
    glowLayer.clearLayers();

    const zp = clamp01((currentZoom - 5.2) / 3.0);
    const sizeMul = 0.85 + zp * 1.15; // grows as you zoom in

    ports.forEach((port) => {
      const snap = snapByPort.get(port.portCd);
      if (!congestionFilterMatches(congestionFilter, snap)) return;
      if (!snap || snap.isReal !== true) return; // no glow for no-data ports
      const level = snap.congestionLevel;
      // Hotter congestion → bigger thermal blob. The thermal ramp itself
      // (red→…→teal) is in CSS per level, so the core temperature reads the
      // congestion and the blob fades through cooler bands like a real heatmap.
      const base =
        level === "severe" ? 230 : level === "high" ? 178 : level === "moderate" ? 138 : 102;
      const size = Math.round(base * sizeMul);
      const icon = L.divIcon({
        className: "rased-heat-glow-wrap",
        html: `<div class="rased-heat-glow lvl-${level}" style="width:${size}px;height:${size}px"></div>`,
        iconSize: [size, size],
        iconAnchor: [size / 2, size / 2],
      });
      L.marker([port.latitude, port.longitude], {
        icon,
        pane: "rased-heat-glow",
        interactive: false,
        keyboard: false,
      }).addTo(glowLayer);
    });
  }, [ports, snapByPort, congestionFilter, currentZoom, ready]);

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

  // Premium traffic simulation — deterministic, seeded vehicle scene arranged
  // around each port by congestion / flow / vehicle mix. Lanes + vehicles live
  // on dedicated panes; vehicles animate with a delta-time rAF loop.
  useEffect(() => {
    const L = leafletRef.current;
    const map = mapRef.current;
    const laneLayer = laneLayerRef.current;
    const vehicleLayer = vehicleLayerRef.current;

    // Always stop any prior animation + clear before (re)building.
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    vehicleAnimRef.current = null;
    if (laneLayer) laneLayer.clearLayers();
    if (vehicleLayer) vehicleLayer.clearLayers();
    if (!L || !map || !laneLayer || !vehicleLayer) return;
    // Traffic simulation temporarily hidden (heatmap + port markers stay).
    // Flip TRAFFIC_VEHICLES_ENABLED back to true to restore it.
    if (!TRAFFIC_VEHICLES_ENABLED) return;

    const isMobile = typeof window !== "undefined" && window.innerWidth < 768;
    const reducedMotion =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const { scenes } = buildTrafficScenes(ports, snapByPort, {
      zoom: currentZoom,
      isMobile,
      theme,
      selectedPortCd,
      reducedMotion,
      passesFilter: (snap) => congestionFilterMatches(congestionFilter, snap),
    });

    if (scenes.length === 0) return;

    const iconSize = vehiclePixelSize(currentZoom);
    const anyPortSelected = !!selectedPortCd;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const animated: Array<{ data: TrafficVehicle; marker: any }> = [];

    for (const scene of scenes) {
      // Lanes — congestion-tinted, on the lanes pane (below vehicles + markers).
      for (const lane of scene.lanes) {
        L.polyline([lane.from, lane.to], {
          pane: "rased-traffic-lanes",
          color: lane.color,
          weight: lane.weight,
          opacity: lane.opacity,
          lineCap: "round",
          dashArray: lane.dashArray,
          interactive: false,
        }).addTo(laneLayer);
      }

      // Vehicles — sprite markers on the vehicles pane.
      for (const v of scene.vehicles) {
        // When a port is selected, other ports' vehicles are muted to cut
        // unrelated clutter and keep the selected corridor readable.
        const muted = anyPortSelected && !v.selected;
        const html = buildRasedVehicleHtml({
          kind: v.kind,
          rotationDeg: v.headingDeg,
          scale: v.scale,
          glow: v.glow,
          theme,
          congestionLevel: snapByPort.get(v.portCd)?.congestionLevel ?? "low",
          selected: v.selected,
          muted,
          queued: v.queued,
        });
        const icon = L.divIcon({
          className: "rased-vehicle-wrap",
          html,
          iconSize: [iconSize, iconSize],
          iconAnchor: [iconSize / 2, iconSize / 2],
        });
        const lat = v.from[0] + (v.to[0] - v.from[0]) * v.progress;
        const lng = v.from[1] + (v.to[1] - v.from[1]) * v.progress;
        const marker = L.marker([lat, lng], {
          icon,
          pane: "rased-traffic-vehicles",
          interactive: false,
          keyboard: false,
        }).addTo(vehicleLayer);
        animated.push({ data: { ...v }, marker });
      }
    }

    // prefers-reduced-motion → render the arranged scene statically, no rAF.
    if (reducedMotion || animated.length === 0) return;

    vehicleAnimRef.current = { vehicles: animated, last: 0 };
    const tick = (ts: number) => {
      const state = vehicleAnimRef.current;
      if (!state) return;
      // Delta-time so motion is frame-rate independent; clamp to avoid a jump
      // after the tab was backgrounded.
      const dt = state.last ? Math.min(0.1, (ts - state.last) / 1000) : 0;
      state.last = ts;
      for (const v of state.vehicles) {
        v.data.progress = (v.data.progress + v.data.speed * dt) % 1;
        const lat = v.data.from[0] + (v.data.to[0] - v.data.from[0]) * v.data.progress;
        const lng = v.data.from[1] + (v.data.to[1] - v.data.from[1]) * v.data.progress;
        v.marker.setLatLng([lat, lng]);
      }
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);

    return () => {
      if (rafRef.current) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      vehicleAnimRef.current = null;
    };
  }, [ports, snapByPort, ready, theme, currentZoom, congestionFilter, selectedPortCd]);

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
    const baseMinZoom = mapRect ? selectedPortMinZoomForSize(mapRect.width, mapRect.height) : 6.05;
    const baseMaxZoom = mapRect ? selectedPortMaxZoomForSize(mapRect.width, mapRect.height) : 7;
    const minZoom = interactionMode === "focus" ? Math.max(baseMinZoom, focusZoom ?? 7.25) : baseMinZoom;
    const maxZoom = interactionMode === "focus" ? Math.max(baseMaxZoom, minZoom + 0.25) : baseMaxZoom;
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
  }, [selectedPortCd, ports, detachHeatLayer, keepLatLngVisible, scheduleInvalidate, interactionMode, focusZoom]);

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
    setInternalTheme((t) => {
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
      {interactionMode !== "focus" && (
        <div className="rased-map-controls">
          {themeOverride == null && (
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
          )}
          <button type="button" className="rased-map-btn" onClick={reset} title={lang === "ar" ? "إعادة العرض" : "Reset view"}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
              <path d="M3 3v5h5" />
            </svg>
          </button>
        </div>
      )}
      {interactionMode !== "focus" && <MapClockWidget lang={lang === "ar" ? "ar" : "en"} />}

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
  const timeStr = now.toLocaleTimeString(isAr ? "ar-SA-u-nu-latn" : "en-US", { hour: "2-digit", minute: "2-digit" });
  const dayStr = isAr ? AR_WEEKDAY_LONG[now.getDay()] : EN_WEEKDAY_LONG[now.getDay()];
  const dateStr = now.toLocaleDateString(isAr ? "ar-SA-u-ca-gregory-nu-latn" : "en-US", {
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
