import { Redirect, Stack } from "expo-router";
import React, { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { useAuth } from "@/auth/AuthProvider";
import { useTheme } from "@/theme/ThemeProvider";
import { AppText } from "@/ui/Text";
import { Button } from "@/ui/Button";

/** Guards the operational app; renders a biometric-unlock gate when locked. */
export default function AppLayout() {
  const { status, unlock } = useAuth();
  const theme = useTheme();
  const { t } = useTranslation();

  // Auto-prompt biometrics when entering the locked state.
  useEffect(() => {
    if (status === "locked") void unlock();
  }, [status, unlock]);

  if (status === "unauthenticated") return <Redirect href="/login" />;

  if (status === "locked") {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: theme.colors.background }}>
        <View style={{ flex: 1, justifyContent: "center", gap: theme.spacing.xl, padding: theme.spacing.xl }}>
          <AppText variant="display" color={theme.colors.accent} align="center">
            {t("app.name")}
          </AppText>
          <Button title={t("auth.biometricUnlock")} onPress={() => void unlock()} />
        </View>
      </SafeAreaView>
    );
  }

  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: theme.colors.background },
        animation: "slide_from_right",
      }}
    >
      <Stack.Screen name="overview" />
      <Stack.Screen name="port/[portCd]" />
      <Stack.Screen name="port/[portCd]/day/[date]" />
    </Stack>
  );
}
