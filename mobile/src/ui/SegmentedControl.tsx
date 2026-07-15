import * as Haptics from "expo-haptics";
import React from "react";
import { Pressable, View } from "react-native";

import { useTheme } from "@/theme/ThemeProvider";
import { AppText } from "./Text";

export interface SegmentOption<T extends string | number> {
  value: T;
  label: string;
  /** Optional leading color dot (e.g. group accent / congestion). */
  color?: string;
}

export interface SegmentedControlProps<T extends string | number> {
  options: SegmentOption<T>[];
  value: T;
  onChange: (value: T) => void;
  scrollable?: boolean;
}

/** iOS-style segmented control; honors RTL via row layout + flex. */
export function SegmentedControl<T extends string | number>({
  options,
  value,
  onChange,
}: SegmentedControlProps<T>) {
  const theme = useTheme();
  return (
    <View
      style={{
        flexDirection: "row",
        backgroundColor: theme.colors.surface,
        borderRadius: theme.radius.md,
        padding: 3,
        borderWidth: 1,
        borderColor: theme.colors.border,
      }}
      accessibilityRole="tablist"
    >
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <Pressable
            key={String(opt.value)}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            onPress={() => {
              if (!active) {
                void Haptics.selectionAsync();
                onChange(opt.value);
              }
            }}
            style={{
              flex: 1,
              flexDirection: "row",
              gap: theme.spacing.xs,
              alignItems: "center",
              justifyContent: "center",
              paddingVertical: theme.spacing.sm,
              borderRadius: theme.radius.sm,
              backgroundColor: active ? theme.colors.primary : "transparent",
            }}
          >
            {opt.color ? (
              <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: opt.color }} />
            ) : null}
            <AppText
              variant="meta"
              color={active ? theme.colors.primaryText : theme.colors.textSecondary}
              numberOfLines={1}
              style={{ fontFamily: theme.fonts.semibold }}
            >
              {opt.label}
            </AppText>
          </Pressable>
        );
      })}
    </View>
  );
}
