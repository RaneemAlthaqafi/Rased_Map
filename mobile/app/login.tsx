import { Redirect } from "expo-router";
import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { ApiError } from "@/api/client";
import { useAuth } from "@/auth/AuthProvider";
import { LanguageToggle } from "@/components/LanguageToggle";
import { useTheme } from "@/theme/ThemeProvider";
import { AppText } from "@/ui/Text";
import { Button } from "@/ui/Button";
import { Input } from "@/ui/Input";

export default function LoginScreen() {
  const theme = useTheme();
  const { t } = useTranslation();
  const { status, login } = useAuth();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  if (status === "authenticated" || status === "locked") {
    return <Redirect href="/overview" />;
  }

  const onSubmit = async () => {
    setError(null);
    setSubmitting(true);
    try {
      await login(email, password);
    } catch (err) {
      if (err instanceof ApiError && (err.status === 401 || err.status === 400)) {
        setError(t("auth.invalidCredentials"));
      } else if (err instanceof ApiError && err.isNetwork) {
        setError(t("errors.network"));
      } else {
        setError(t("errors.generic"));
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: theme.colors.background }}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <View style={{ alignItems: "flex-end", padding: theme.spacing.lg }}>
          <LanguageToggle />
        </View>
        <ScrollView
          contentContainerStyle={{
            flexGrow: 1,
            justifyContent: "center",
            padding: theme.spacing.xl,
            gap: theme.spacing.xl,
          }}
          keyboardShouldPersistTaps="handled"
        >
          <View style={{ gap: theme.spacing.xs, alignItems: "center" }}>
            <AppText variant="display" color={theme.colors.accent}>
              {t("app.name")}
            </AppText>
            <AppText variant="body" tone="secondary" align="center">
              {t("app.tagline")}
            </AppText>
          </View>

          <View style={{ gap: theme.spacing.lg }}>
            <AppText variant="h3" align="start">
              {t("auth.title")}
            </AppText>
            <Input
              label={t("auth.email")}
              value={email}
              onChangeText={setEmail}
              autoCapitalize="none"
              autoComplete="email"
              keyboardType="email-address"
              textContentType="username"
              editable={!submitting}
            />
            <Input
              label={t("auth.password")}
              value={password}
              onChangeText={setPassword}
              secureTextEntry
              textContentType="password"
              editable={!submitting}
              error={error ?? undefined}
              onSubmitEditing={onSubmit}
              returnKeyType="go"
            />
            <Button
              title={submitting ? t("auth.signingIn") : t("auth.signIn")}
              loading={submitting}
              disabled={!email || !password}
              onPress={onSubmit}
            />
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
