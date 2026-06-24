import React, { createContext, useCallback, useContext, useMemo, useState } from "react";
import { useColorScheme } from "react-native";

import {
  fonts,
  motion,
  palette,
  radius,
  shadows,
  spacing,
  themes,
  typography,
  type ThemeColors,
  type ThemeName,
} from "./tokens";

export interface Theme {
  name: ThemeName;
  colors: ThemeColors;
  spacing: typeof spacing;
  radius: typeof radius;
  typography: typeof typography;
  fonts: typeof fonts;
  shadows: typeof shadows;
  motion: typeof motion;
  palette: typeof palette;
}

interface ThemeContextValue {
  theme: Theme;
  /** "system" follows the OS; explicit dark/light overrides it. */
  mode: ThemeName | "system";
  setMode: (mode: ThemeName | "system") => void;
  toggle: () => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

function buildTheme(name: ThemeName): Theme {
  return {
    name,
    colors: themes[name],
    spacing,
    radius,
    typography,
    fonts,
    shadows,
    motion,
    palette,
  };
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const system = useColorScheme();
  const [mode, setMode] = useState<ThemeName | "system">("system");

  const resolvedName: ThemeName =
    mode === "system" ? (system === "light" ? "light" : "dark") : mode;

  const theme = useMemo(() => buildTheme(resolvedName), [resolvedName]);

  const toggle = useCallback(() => {
    setMode((prev) => {
      const current = prev === "system" ? resolvedName : prev;
      return current === "dark" ? "light" : "dark";
    });
  }, [resolvedName]);

  const value = useMemo<ThemeContextValue>(
    () => ({ theme, mode, setMode, toggle }),
    [theme, mode, toggle],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): Theme {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error("useTheme must be used within ThemeProvider");
  return ctx.theme;
}

export function useThemeControls(): Omit<ThemeContextValue, "theme"> {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error("useThemeControls must be used within ThemeProvider");
  const { mode, setMode, toggle } = ctx;
  return { mode, setMode, toggle };
}
