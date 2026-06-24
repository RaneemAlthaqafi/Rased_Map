import React from "react";
import { StyleSheet, View, type ViewProps } from "react-native";

import { useTheme } from "@/theme/ThemeProvider";

export interface CardProps extends ViewProps {
  padded?: boolean;
  elevated?: boolean;
  /** Visually de-emphasize (used for no-data / simulated content). */
  muted?: boolean;
}

export function Card({ padded = true, elevated = false, muted = false, style, children, ...rest }: CardProps) {
  const theme = useTheme();
  return (
    <View
      {...rest}
      style={[
        {
          backgroundColor: muted ? "transparent" : theme.colors.surface,
          borderColor: theme.colors.border,
          borderWidth: StyleSheet.hairlineWidth,
          borderRadius: theme.radius.card,
          padding: padded ? theme.spacing.md : 0,
          opacity: muted ? 0.6 : 1,
        },
        elevated && theme.shadows.sm,
        style,
      ]}
    >
      {children}
    </View>
  );
}
