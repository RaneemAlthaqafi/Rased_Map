import { Redirect } from "expo-router";
import React from "react";
import { ActivityIndicator, View } from "react-native";

import { useAuth } from "@/auth/AuthProvider";
import { useTheme } from "@/theme/ThemeProvider";

/** Entry redirect: send to the operational app or to login based on session. */
export default function Index() {
  const { status } = useAuth();
  const theme = useTheme();

  if (status === "loading") {
    return (
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: theme.colors.background }}>
        <ActivityIndicator color={theme.colors.accent} />
      </View>
    );
  }

  if (status === "unauthenticated") return <Redirect href="/login" />;
  // authenticated OR locked → the (app) group handles the biometric lock overlay.
  return <Redirect href="/overview" />;
}
