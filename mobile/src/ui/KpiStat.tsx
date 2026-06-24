import React from "react";
import { View } from "react-native";

import { AppText } from "./Text";

export interface KpiStatProps {
  label: string;
  value: string;
  accent?: string;
  hint?: string;
  /** Render muted when the underlying value is not real/available. */
  muted?: boolean;
}

export function KpiStat({ label, value, accent, hint, muted = false }: KpiStatProps) {
  return (
    <View style={{ gap: 2, opacity: muted ? 0.55 : 1, minWidth: 0 }}>
      <AppText variant="meta" tone="secondary" numberOfLines={1}>
        {label}
      </AppText>
      <AppText variant="h2" tabular color={accent} numberOfLines={1} adjustsFontSizeToFit>
        {value}
      </AppText>
      {hint ? (
        <AppText variant="meta" tone="muted" numberOfLines={1}>
          {hint}
        </AppText>
      ) : null}
    </View>
  );
}
