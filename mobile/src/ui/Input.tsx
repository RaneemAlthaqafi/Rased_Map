import React, { forwardRef } from "react";
import { I18nManager, TextInput, View, type TextInputProps } from "react-native";

import { useTheme } from "@/theme/ThemeProvider";
import { AppText } from "./Text";

export interface InputProps extends TextInputProps {
  label?: string;
  error?: string;
}

export const Input = forwardRef<TextInput, InputProps>(function Input(
  { label, error, style, ...rest },
  ref,
) {
  const theme = useTheme();
  return (
    <View style={{ gap: theme.spacing.xs }}>
      {label ? (
        <AppText variant="meta" tone="secondary" align="start">
          {label}
        </AppText>
      ) : null}
      <TextInput
        ref={ref}
        placeholderTextColor={theme.colors.textMuted}
        style={[
          {
            minHeight: 52,
            paddingHorizontal: theme.spacing.lg,
            borderRadius: theme.radius.md,
            borderWidth: 1,
            borderColor: error ? theme.colors.danger : theme.colors.border,
            backgroundColor: theme.colors.surface,
            color: theme.colors.text,
            fontFamily: theme.fonts.regular,
            fontSize: theme.typography.body.size,
            textAlign: I18nManager.isRTL ? "right" : "left",
          },
          style,
        ]}
        {...rest}
      />
      {error ? (
        <AppText variant="meta" tone="danger" align="start">
          {error}
        </AppText>
      ) : null}
    </View>
  );
});
