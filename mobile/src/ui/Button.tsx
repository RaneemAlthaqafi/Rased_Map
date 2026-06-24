import * as Haptics from "expo-haptics";
import React from "react";
import { ActivityIndicator, Pressable, View, type PressableProps } from "react-native";

import { useTheme } from "@/theme/ThemeProvider";
import { AppText } from "./Text";

export interface ButtonProps extends Omit<PressableProps, "style"> {
  title: string;
  variant?: "primary" | "secondary" | "ghost";
  loading?: boolean;
  fullWidth?: boolean;
}

export function Button({
  title,
  variant = "primary",
  loading = false,
  fullWidth = true,
  disabled,
  onPress,
  ...rest
}: ButtonProps) {
  const theme = useTheme();
  const isDisabled = disabled || loading;

  const bg =
    variant === "primary"
      ? theme.colors.primary
      : variant === "secondary"
        ? theme.colors.surfaceStrong
        : "transparent";
  const fg = variant === "primary" ? theme.colors.primaryText : theme.colors.text;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: isDisabled, busy: loading }}
      disabled={isDisabled}
      onPress={(e) => {
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        onPress?.(e);
      }}
      style={({ pressed }) => ({
        opacity: isDisabled ? 0.5 : pressed ? 0.85 : 1,
        alignSelf: fullWidth ? "stretch" : "flex-start",
      })}
      {...rest}
    >
      <View
        style={{
          minHeight: 50,
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "center",
          gap: theme.spacing.sm,
          paddingHorizontal: theme.spacing.xl,
          borderRadius: theme.radius.md,
          backgroundColor: bg,
          borderWidth: variant === "ghost" ? 1 : 0,
          borderColor: theme.colors.border,
        }}
      >
        {loading ? <ActivityIndicator color={fg} /> : null}
        <AppText variant="bodyStrong" color={fg} style={{ fontFamily: theme.fonts.semibold }}>
          {title}
        </AppText>
      </View>
    </Pressable>
  );
}
