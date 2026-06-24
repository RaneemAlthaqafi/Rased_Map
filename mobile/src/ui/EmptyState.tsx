import React from "react";
import { ActivityIndicator, View } from "react-native";

import { useTheme } from "@/theme/ThemeProvider";
import { AppText } from "./Text";
import { Button } from "./Button";

export interface EmptyStateProps {
  title: string;
  subtitle?: string;
  loading?: boolean;
  retryLabel?: string;
  onRetry?: () => void;
}

export function EmptyState({ title, subtitle, loading, retryLabel, onRetry }: EmptyStateProps) {
  const theme = useTheme();
  return (
    <View
      style={{
        alignItems: "center",
        justifyContent: "center",
        gap: theme.spacing.md,
        padding: theme.spacing["2xl"],
      }}
    >
      {loading ? <ActivityIndicator color={theme.colors.accent} /> : null}
      <AppText variant="h3" align="center">
        {title}
      </AppText>
      {subtitle ? (
        <AppText variant="body" tone="secondary" align="center">
          {subtitle}
        </AppText>
      ) : null}
      {onRetry && retryLabel ? (
        <Button title={retryLabel} variant="secondary" fullWidth={false} onPress={onRetry} />
      ) : null}
    </View>
  );
}
