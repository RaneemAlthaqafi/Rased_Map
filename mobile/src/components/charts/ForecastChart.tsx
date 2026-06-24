import React, { useState } from "react";
import { View, type LayoutChangeEvent } from "react-native";
import Svg, { Circle, Path, Line } from "react-native-svg";

import type { ForecastSeriesPoint } from "@/domain/transforms";
import { useTheme } from "@/theme/ThemeProvider";
import { extentOf, makeXScale, makeYScale } from "./chartScale";

export interface ForecastChartProps {
  series: ForecastSeriesPoint[];
  color?: string;
  height?: number;
}

/**
 * Predicted line + confidence band + observed actuals. The predicted line is
 * dashed over the prediction horizon (today/future) and solid over the past,
 * so observed vs forecast reads at a glance.
 */
export function ForecastChart({ series, color, height = 180 }: ForecastChartProps) {
  const theme = useTheme();
  const [width, setWidth] = useState(0);
  const lineColor = color ?? theme.colors.accent;
  const padX = 8;
  const padY = 12;

  const onLayout = (e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width);

  if (series.length === 0 || width === 0) {
    return <View onLayout={onLayout} style={{ height }} />;
  }

  const ext = extentOf(
    series.flatMap((p) => [p.predicted, p.actual, p.lower, p.upper]),
  );
  const x = makeXScale(series.length, width, padX);
  const y = makeYScale(ext, height, padY);

  // Confidence band polygon (upper forward, lower backward).
  const bandPts = series.filter((p) => p.lower != null && p.upper != null);
  let bandPath = "";
  if (bandPts.length >= 2) {
    const up = bandPts.map((p) => `${x(series.indexOf(p))},${y(p.upper as number)}`);
    const lo = bandPts
      .slice()
      .reverse()
      .map((p) => `${x(series.indexOf(p))},${y(p.lower as number)}`);
    bandPath = `M${up.join("L")}L${lo.join("L")}Z`;
  }

  const buildLine = (key: "predicted" | "actual") => {
    let d = "";
    let started = false;
    series.forEach((p, i) => {
      const v = p[key];
      if (v == null) {
        started = false;
        return;
      }
      d += `${started ? "L" : "M"}${x(i)},${y(v)}`;
      started = true;
    });
    return d;
  };

  return (
    <View onLayout={onLayout}>
      <Svg width={width} height={height}>
        {/* baseline */}
        <Line x1={padX} y1={height - padY} x2={width - padX} y2={height - padY} stroke={theme.colors.border} strokeWidth={1} />
        {bandPath ? <Path d={bandPath} fill={lineColor} opacity={0.14} /> : null}
        {/* predicted */}
        <Path d={buildLine("predicted")} stroke={lineColor} strokeWidth={2} fill="none" strokeDasharray="5 4" opacity={0.9} />
        {/* actual (observed) */}
        <Path d={buildLine("actual")} stroke={theme.colors.text} strokeWidth={2.5} fill="none" />
        {series.map((p, i) =>
          p.actual != null ? (
            <Circle key={`a-${p.date}`} cx={x(i)} cy={y(p.actual)} r={2.5} fill={theme.colors.text} />
          ) : null,
        )}
      </Svg>
    </View>
  );
}
