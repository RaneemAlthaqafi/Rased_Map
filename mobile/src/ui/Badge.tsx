import React from "react";
import { View } from "react-native";

import { useTheme } from "@/theme/ThemeProvider";
import { AppText } from "./Text";

export interface BadgeProps {
  label: string;
  /** Background color (e.g. congestion bg). */
  bg?: string;
  fg?: string;
  dotColor?: string;
}

/**
 * Compact status pill. When `bg`/`fg` are omitted it renders a neutral chip
 * with an optional leading color dot — useful where color must be paired with
 * a text label for accessibility.
 */
export function Badge({ label, bg, fg, dotColor }: BadgeProps) {
  const theme = useTheme();
  const background = bg ?? theme.colors.surfaceStrong;
  const foreground = fg ?? theme.colors.text;
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: theme.spacing.xs,
        paddingVertical: theme.spacing.xs / 2 + 2,
        paddingHorizontal: theme.spacing.sm,
        borderRadius: theme.radius.pill,
        backgroundColor: background,
        alignSelf: "flex-start",
      }}
      accessibilityRole="text"
    >
      {dotColor ? (
        <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: dotColor }} />
      ) : null}
      <AppText variant="meta" color={foreground} style={{ fontFamily: theme.fonts.semibold }}>
        {label}
      </AppText>
    </View>
  );
}
