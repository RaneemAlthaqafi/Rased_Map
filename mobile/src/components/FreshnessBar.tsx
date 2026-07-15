import React, { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { View } from "react-native";

import { useDataStatus } from "@/api/queries";
import { deriveFreshness, type FreshnessState } from "@/domain/freshness";
import { formatRelative } from "@/domain/format";
import type { Lang } from "@/i18n";
import { useTheme } from "@/theme/ThemeProvider";
import { AppText } from "@/ui/Text";

const STATE_DOT: Record<FreshnessState, "success" | "warning" | "danger" | "muted"> = {
  live: "success",
  stale: "warning",
  offline: "danger",
  never: "danger",
  checking: "muted",
};

/**
 * Slim status strip: green = up to date, amber = stale, red = offline/never.
 * Pairs color with a text label (accessibility) and shows "last updated Xh ago".
 */
export function FreshnessBar() {
  const theme = useTheme();
  const { t, i18n } = useTranslation();
  const lang = i18n.language as Lang;
  const { data, isError, isLoading } = useDataStatus();

  const { state, newestModifiedIso } = useMemo(
    () => deriveFreshness({ dataStatus: data, isError, isLoading }),
    [data, isError, isLoading],
  );

  const dotTone = STATE_DOT[state];
  const dotColor = {
    success: theme.colors.success,
    warning: theme.colors.warning,
    danger: theme.colors.danger,
    muted: theme.colors.muted,
  }[dotTone];

  const stateLabel = t(`freshness.${state}`);
  const updatedText =
    state === "never"
      ? ""
      : `${t("freshness.lastUpdated")} ${formatRelative(newestModifiedIso, lang)}`;

  return (
    <View
      accessibilityRole="summary"
      accessibilityLabel={`${stateLabel}. ${updatedText}`}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: theme.spacing.sm,
        paddingVertical: theme.spacing.xs,
        paddingHorizontal: theme.spacing.lg,
        backgroundColor: theme.colors.surface,
        borderBottomWidth: 1,
        borderColor: theme.colors.border,
      }}
    >
      <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: dotColor }} />
      <AppText variant="meta" color={dotColor} style={{ fontFamily: theme.fonts.semibold }}>
        {stateLabel}
      </AppText>
      {updatedText ? (
        <AppText variant="meta" tone="muted" numberOfLines={1} style={{ flex: 1 }}>
          {updatedText}
        </AppText>
      ) : null}
    </View>
  );
}
