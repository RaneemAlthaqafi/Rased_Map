import React, { useState } from "react";
import { View, type LayoutChangeEvent } from "react-native";
import Svg, { Rect } from "react-native-svg";

import type { HourlyPointVM } from "@/domain/transforms";
import { useTheme } from "@/theme/ThemeProvider";
import { extentOf, makeYScale } from "./chartScale";

export interface HourlyChartProps {
  hours: HourlyPointVM[];
  peakHour?: number | null;
  color?: string;
  height?: number;
}

/** 24-bar hourly profile; the peak hour bar uses the accent color. */
export function HourlyChart({ hours, peakHour, color, height = 150 }: HourlyChartProps) {
  const theme = useTheme();
  const [width, setWidth] = useState(0);
  const barColor = color ?? theme.colors.accent;
  const padY = 8;

  const onLayout = (e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width);

  if (width === 0) return <View onLayout={onLayout} style={{ height }} />;

  const ext = extentOf([0, ...hours.map((h) => h.predicted)], 0.05);
  const y = makeYScale(ext, height, padY);
  const slot = width / 24;
  const barW = Math.max(2, slot * 0.6);
  const baseY = height - padY;

  return (
    <View onLayout={onLayout}>
      <Svg width={width} height={height}>
        {hours.map((h) => {
          if (h.predicted == null) return null;
          const top = y(h.predicted);
          const cx = h.hour * slot + slot / 2;
          const isPeak = peakHour === h.hour;
          return (
            <Rect
              key={h.hour}
              x={cx - barW / 2}
              y={top}
              width={barW}
              height={Math.max(1, baseY - top)}
              rx={2}
              fill={isPeak ? barColor : theme.colors.textMuted}
              opacity={isPeak ? 1 : 0.5}
            />
          );
        })}
      </Svg>
    </View>
  );
}
