import * as Haptics from "expo-haptics";
import React from "react";
import { useTranslation } from "react-i18next";
import { Pressable, View } from "react-native";

import { congestionColorForCard, type PortCardVM } from "@/domain/transforms";
import { congestionText, formatCompact } from "@/domain/format";
import { getPortSeed } from "@/domain/ports";
import type { Lang } from "@/i18n";
import { useTheme } from "@/theme/ThemeProvider";
import { AppText } from "@/ui/Text";
import { Card } from "@/ui/Card";

export interface PortListItemProps {
  card: PortCardVM;
  onPress: (portCd: string) => void;
}

export function PortListItem({ card, onPress }: PortListItemProps) {
  const theme = useTheme();
  const { t, i18n } = useTranslation();
  const lang = i18n.language as Lang;

  const seed = getPortSeed(card.portCd);
  const name = lang === "ar" ? card.nameAr : card.nameEn;
  const region = lang === "ar" ? seed?.regionHint : seed?.regionHintEn;
  const cc = congestionColorForCard(card);

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={name}
      onPress={() => {
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        onPress(card.portCd);
      }}
      style={({ pressed }) => ({ opacity: pressed ? 0.9 : 1 })}
    >
      <Card muted={!card.hasData} style={{ flexDirection: "row", alignItems: "center", gap: theme.spacing.md }}>
        <View
          style={{
            width: 12,
            height: 12,
            borderRadius: 6,
            backgroundColor: cc?.bg ?? theme.colors.muted,
          }}
        />
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <AppText variant="bodyStrong" numberOfLines={1} align="start">
            {name}
          </AppText>
          <AppText variant="meta" tone="muted" numberOfLines={1} align="start">
            {region ?? ""}
          </AppText>
        </View>
        <View style={{ alignItems: "flex-end", gap: 2 }}>
          {card.hasData && card.totalToday != null ? (
            <>
              <AppText variant="bodyStrong" tabular align="end">
                {formatCompact(card.totalToday, lang)}
              </AppText>
              <AppText variant="meta" color={cc?.bg} align="end" numberOfLines={1}>
                {card.congestionLevel ? congestionText(card.congestionLevel, lang) : ""}
              </AppText>
            </>
          ) : (
            <AppText variant="meta" tone="muted">
              {t("common.noData")}
            </AppText>
          )}
        </View>
      </Card>
    </Pressable>
  );
}
