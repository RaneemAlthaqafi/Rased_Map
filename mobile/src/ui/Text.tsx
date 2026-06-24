import React from "react";
import { I18nManager, StyleSheet, Text as RNText, type TextProps as RNTextProps } from "react-native";

import { useTheme } from "@/theme/ThemeProvider";
import { fontForWeight } from "@/theme/tokens";

export type TextVariant = "display" | "h2" | "h3" | "body" | "bodyStrong" | "meta";
export type TextTone = "default" | "secondary" | "muted" | "primary" | "danger" | "success" | "inverse";

export interface AppTextProps extends RNTextProps {
  variant?: TextVariant;
  tone?: TextTone;
  /** Use tabular figures for numbers (alignment in KPI columns). */
  tabular?: boolean;
  /** Force start/center/end alignment (logical, honoring RTL). */
  align?: "start" | "center" | "end";
  color?: string;
}

export function AppText({
  variant = "body",
  tone = "default",
  tabular = false,
  align,
  color,
  style,
  children,
  ...rest
}: AppTextProps) {
  const theme = useTheme();
  const t = theme.typography[variant];

  const toneColor =
    color ??
    {
      default: theme.colors.text,
      secondary: theme.colors.textSecondary,
      muted: theme.colors.textMuted,
      primary: theme.colors.primary,
      danger: theme.colors.danger,
      success: theme.colors.success,
      inverse: theme.colors.primaryText,
    }[tone];

  const textAlign =
    align === "center"
      ? "center"
      : align === "start"
        ? I18nManager.isRTL
          ? "right"
          : "left"
        : align === "end"
          ? I18nManager.isRTL
            ? "left"
            : "right"
          : undefined;

  return (
    <RNText
      {...rest}
      style={[
        {
          fontFamily: fontForWeight(t.weight),
          fontSize: t.size,
          lineHeight: t.lineHeight,
          color: toneColor,
        },
        tabular && styles.tabular,
        textAlign ? { textAlign } : null,
        style,
      ]}
    >
      {children}
    </RNText>
  );
}

const styles = StyleSheet.create({
  tabular: {
    fontVariant: ["tabular-nums"],
  },
});
