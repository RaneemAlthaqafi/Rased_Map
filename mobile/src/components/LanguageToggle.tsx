import * as Haptics from "expo-haptics";
import React, { useCallback } from "react";
import { useTranslation } from "react-i18next";
import { Alert, Pressable } from "react-native";

import { applyDirection, type Lang } from "@/i18n";
import { useTheme } from "@/theme/ThemeProvider";
import { AppText } from "@/ui/Text";

/**
 * Toggles ar↔en. Because switching RTL/LTR requires a native reload to fully
 * apply, we inform the user when a restart is needed (RN limitation).
 */
export function LanguageToggle() {
  const theme = useTheme();
  const { i18n } = useTranslation();
  const current = i18n.language as Lang;
  const next: Lang = current === "ar" ? "en" : "ar";

  const onPress = useCallback(() => {
    void Haptics.selectionAsync();
    void i18n.changeLanguage(next);
    const { changed } = applyDirection(next);
    if (changed) {
      Alert.alert(
        next === "ar" ? "إعادة التشغيل مطلوبة" : "Restart required",
        next === "ar"
          ? "أعد فتح التطبيق لتطبيق اتجاه الواجهة بالكامل."
          : "Reopen the app to fully apply the layout direction.",
      );
    }
  }, [i18n, next]);

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={next === "ar" ? "التبديل إلى العربية" : "Switch to English"}
      onPress={onPress}
      hitSlop={8}
      style={{
        paddingHorizontal: theme.spacing.md,
        paddingVertical: theme.spacing.xs,
        borderRadius: theme.radius.pill,
        backgroundColor: theme.colors.surfaceStrong,
      }}
    >
      <AppText variant="meta" style={{ fontFamily: theme.fonts.semibold }}>
        {current === "ar" ? "EN" : "ع"}
      </AppText>
    </Pressable>
  );
}
