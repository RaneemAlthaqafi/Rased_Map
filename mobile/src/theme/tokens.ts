/**
 * Rased design tokens — the single source of brand truth for mobile.
 *
 * Values are lifted verbatim from the web brand system (globals.css,
 * rased.css, colors.ts, BrandGuide). Keep this file free of platform/React
 * imports so it can be unit-tested and shared.
 */

/** Raw brand palette (theme-independent hues). */
export const palette = {
  teal: "#007C8A", // ZATCA primary — headers, CTAs, borders
  tealMid: "#4FBBBD", // highlight / actual values / low congestion
  navy: "#04252a", // deep navy — dark panel base
  // Direction accents (warm = inbound, cool = outbound).
  arrival: "#F08C3A", // group 1 — passengers in
  departure: "#5DADE2", // group 2 — passengers out
  importGold: "#FABB33", // group 3 — cargo in
  exportMint: "#4FCC8A", // group 4 — cargo out
  // Congestion scale.
  congestionLow: "#4FBBBD",
  congestionModerate: "#0996D4",
  congestionHigh: "#FABB33",
  congestionSevere: "#E84A41",
} as const;

/** Per-traffic-group accent (1..4). Mirrors web GROUP_ACCENTS. */
export const GROUP_ACCENTS: Record<number, string> = {
  1: palette.arrival,
  2: palette.departure,
  3: palette.importGold,
  4: palette.exportMint,
};

export function colorForGroup(group: number): string {
  return GROUP_ACCENTS[group] ?? palette.arrival;
}

export type ThemeName = "dark" | "light";

export interface ThemeColors {
  background: string;
  backgroundElevated: string;
  surface: string; // glass card base
  surfaceStrong: string;
  border: string;
  borderStrong: string;
  text: string;
  textSecondary: string;
  textMuted: string;
  primary: string;
  primaryText: string;
  accent: string;
  focusRing: string;
  // Semantic
  success: string;
  warning: string;
  danger: string;
  // Honesty: muted treatment for simulated / stale / unavailable data.
  muted: string;
}

export const themes: Record<ThemeName, ThemeColors> = {
  dark: {
    background: palette.navy,
    backgroundElevated: "#06303a",
    surface: "rgba(255,255,255,0.05)",
    surfaceStrong: "rgba(255,255,255,0.08)",
    border: "rgba(255,255,255,0.08)",
    borderStrong: "rgba(255,255,255,0.16)",
    text: "#f4f7fd",
    textSecondary: "#9bb5cc",
    textMuted: "#6f8aa3",
    primary: palette.teal,
    primaryText: "#f4f7fd",
    accent: palette.tealMid,
    focusRing: "rgba(79,187,189,0.9)",
    success: "#4FCC8A",
    warning: palette.congestionHigh,
    danger: palette.congestionSevere,
    muted: "#5b7488",
  },
  light: {
    background: "#f0f6fc",
    backgroundElevated: "#ffffff",
    surface: "rgba(255,255,255,0.7)",
    surfaceStrong: "rgba(255,255,255,0.85)",
    border: "rgba(10,18,36,0.1)",
    borderStrong: "rgba(10,18,36,0.18)",
    text: "#0d1b2a",
    textSecondary: "#5a7090",
    textMuted: "#8095ab",
    primary: palette.teal,
    primaryText: "#ffffff",
    accent: palette.teal,
    focusRing: "rgba(0,124,138,0.8)",
    success: "#1f9d6b",
    warning: "#E58236",
    danger: palette.congestionSevere,
    muted: "#9aabbd",
  },
};

/** 4px spacing grid. */
export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  "2xl": 24,
  "3xl": 32,
  "4xl": 40,
} as const;

export const radius = {
  sm: 8,
  md: 10,
  lg: 12,
  xl: 16,
  pill: 999,
  card: 12,
  login: 24,
} as const;

/** Type scale (pt). Weight maps to the registered Somar faces. */
export const typography = {
  display: { size: 30, weight: "700" as const, lineHeight: 38 },
  h2: { size: 19, weight: "700" as const, lineHeight: 26 },
  h3: { size: 15, weight: "600" as const, lineHeight: 22 },
  body: { size: 13, weight: "400" as const, lineHeight: 20 },
  bodyStrong: { size: 13, weight: "600" as const, lineHeight: 20 },
  meta: { size: 11, weight: "500" as const, lineHeight: 16 },
} as const;

/** Somar font family names, registered via expo-font (see fonts.ts). */
export const fonts = {
  regular: "Somar-Regular",
  medium: "Somar-Medium",
  semibold: "Somar-SemiBold",
  bold: "Somar-Bold",
} as const;

export function fontForWeight(weight: string): string {
  switch (weight) {
    case "700":
    case "800":
      return fonts.bold;
    case "600":
      return fonts.semibold;
    case "500":
      return fonts.medium;
    default:
      return fonts.regular;
  }
}

/** Elevation shadows (web parity: small/medium/large). */
export const shadows = {
  sm: {
    shadowColor: "#000",
    shadowOpacity: 0.18,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },
  md: {
    shadowColor: "#000",
    shadowOpacity: 0.22,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 10 },
    elevation: 6,
  },
  lg: {
    shadowColor: "#000",
    shadowOpacity: 0.3,
    shadowRadius: 40,
    shadowOffset: { width: 0, height: 24 },
    elevation: 12,
  },
} as const;

export const motion = {
  fast: 150,
  medium: 250,
  slow: 700,
} as const;
