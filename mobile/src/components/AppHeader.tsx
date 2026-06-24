import { Ionicons } from "@expo/vector-icons";
import React from "react";
import { Pressable, View } from "react-native";

import { useThemeControls, useTheme } from "@/theme/ThemeProvider";
import { AppText } from "@/ui/Text";
import { LanguageToggle } from "./LanguageToggle";

export interface AppHeaderProps {
  title: string;
  subtitle?: string;
  onBack?: () => void;
  right?: React.ReactNode;
}

export function AppHeader({ title, subtitle, onBack, right }: AppHeaderProps) {
  const theme = useTheme();
  const { toggle } = useThemeControls();

  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: theme.spacing.md,
        paddingHorizontal: theme.spacing.lg,
        paddingVertical: theme.spacing.md,
        backgroundColor: theme.colors.background,
      }}
    >
      {onBack ? (
        <Pressable accessibilityRole="button" accessibilityLabel="back" onPress={onBack} hitSlop={10}>
          <Ionicons
            name={theme.name === "dark" ? "chevron-back" : "chevron-back"}
            size={24}
            color={theme.colors.text}
          />
        </Pressable>
      ) : null}
      <View style={{ flex: 1, minWidth: 0 }}>
        <AppText variant="h2" numberOfLines={1} align="start">
          {title}
        </AppText>
        {subtitle ? (
          <AppText variant="meta" tone="secondary" numberOfLines={1} align="start">
            {subtitle}
          </AppText>
        ) : null}
      </View>
      {right}
      <Pressable accessibilityRole="button" accessibilityLabel="toggle theme" onPress={toggle} hitSlop={8}>
        <Ionicons
          name={theme.name === "dark" ? "sunny-outline" : "moon-outline"}
          size={20}
          color={theme.colors.textSecondary}
        />
      </Pressable>
      <LanguageToggle />
    </View>
  );
}
