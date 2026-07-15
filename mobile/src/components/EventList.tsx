import React from "react";
import { useTranslation } from "react-i18next";
import { View } from "react-native";

import type { EventInfo } from "@/api/types";
import { eventDisplayName, eventMetaText } from "@/domain/eventLabels";
import { formatDateFull } from "@/domain/format";
import type { Lang } from "@/i18n";
import { useTheme } from "@/theme/ThemeProvider";
import { AppText } from "@/ui/Text";

export interface EventListProps {
  events: EventInfo[];
  /** When true, hide the per-row date (single-day context). */
  hideDate?: boolean;
}

export function EventList({ events, hideDate = false }: EventListProps) {
  const theme = useTheme();
  const { i18n } = useTranslation();
  const lang = i18n.language as Lang;

  return (
    <View style={{ gap: theme.spacing.sm }}>
      {events.map((ev, idx) => (
        <View
          key={`${ev.date}-${ev.name}-${idx}`}
          style={{ flexDirection: "row", gap: theme.spacing.sm, alignItems: "flex-start" }}
        >
          <View
            style={{
              width: 6,
              height: 6,
              borderRadius: 3,
              marginTop: 7,
              backgroundColor: theme.colors.accent,
            }}
          />
          <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
            <AppText variant="bodyStrong" align="start" numberOfLines={2}>
              {eventDisplayName(ev, lang)}
            </AppText>
            <AppText variant="meta" tone="muted" align="start" numberOfLines={1}>
              {[hideDate ? "" : formatDateFull(ev.date, lang), eventMetaText(ev, lang)]
                .filter(Boolean)
                .join(" · ")}
            </AppText>
          </View>
        </View>
      ))}
    </View>
  );
}
