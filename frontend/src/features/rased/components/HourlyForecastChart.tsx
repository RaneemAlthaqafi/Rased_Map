"use client";

import { useEffect, useMemo, useState } from "react";
import { fetchHourlyForecast, type HourlyForecastPoint } from "@/lib/api/rased-api";
import { formatNum } from "../lib/format";
import { RasedLightningChart } from "./charts/RasedLightningChart";
import { CHART_PALETTE } from "./charts/chartTheme";
import {
  AR,
  flowUnitAr,
  movementLabelAr,
  type FlowType,
  type MovementType,
  type RasedChartSeries,
} from "./charts/chartTypes";

interface Props {
  portCd: number;
  group: number;
  date: string;
  lang: "ar" | "en";
  accent?: string;
  mode?: "dark" | "light";
}

function flowForGroup(group: number): FlowType {
  return group <= 2 ? "passengers" : "trucks";
}
function movementForGroup(group: number): MovementType {
  return group === 1 ? "arrival" : group === 2 ? "departure" : group === 3 ? "import" : "export";
}

/**
 * Today's hourly movement curve for a single (port, group, date), rendered with
 * the unified Rased chart. Operationally this is "the movement today, by hour";
 * we no longer label it as a forecast (per spec — the old `٢٤ ساعة · توقع`
 * wording is gone). Per product spec only hourly *predictions* exist; there are
 * no hourly actuals, so a single current-movement line is drawn.
 */
export function HourlyForecastChart({ portCd, group, date, lang, mode = "dark" }: Props) {
  const isAr = lang === "ar";
  const [rows, setRows] = useState<HourlyForecastPoint[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(false);
    fetchHourlyForecast({ port_cd: portCd, group, date })
      .then((r) => { if (!cancelled) { setRows(r); setLoading(false); } })
      .catch(() => { if (!cancelled) { setError(true); setLoading(false); } });
    return () => { cancelled = true; };
  }, [portCd, group, date]);

  const flow = flowForGroup(group);
  const unit = flowUnitAr(flow);

  // Fill 0..23 so the x-axis is always a full day, even with sparse data.
  const series = useMemo<RasedChartSeries[]>(() => {
    const map = new Map<number, number | null>();
    (rows ?? []).forEach((r) => map.set(r.hour, r.predicted));
    const points = Array.from({ length: 24 }, (_, h) => ({
      x: h,
      labelAr: `${String(h).padStart(2, "0")}:00`,
      value: map.has(h) ? (map.get(h) ?? null) : null,
      unitAr: unit,
      rawHour: h,
    }));
    return [{ key: "actual", labelAr: "الحركة الحالية", color: CHART_PALETTE.actual, points }];
  }, [rows, unit]);

  const total = useMemo(
    () => (rows ?? []).reduce<number>((s, r) => s + (r.predicted ?? 0), 0),
    [rows],
  );
  const hasAny = series[0].points.some((p) => p.value != null && p.value > 0);

  if (loading) {
    return <div className="rased-dual-empty">{isAr ? "جارٍ التحميل…" : "Loading…"}</div>;
  }
  if (error) {
    return <div className="rased-dual-empty">{isAr ? "تعذّر جلب البيانات الساعية" : "Could not load hourly data"}</div>;
  }
  if (!hasAny) {
    return <div className="rased-dual-empty">{isAr ? "لا توجد بيانات ساعية لهذا اليوم" : "No hourly data for this date"}</div>;
  }

  const movementAr = movementLabelAr(movementForGroup(group));

  return (
    <RasedLightningChart
      period="day"
      flowType={flow}
      movementType={movementForGroup(group)}
      titleAr={AR.titleDay}
      takeawayAr={`${movementAr} · ${isAr ? "الإجمالي اليومي" : "Daily total"}: ${formatNum(Math.round(total), lang)}`}
      xAxisTitleAr={AR.xTime}
      yAxisTitleAr={flow === "trucks" ? AR.yTrucks : AR.yPassengers}
      series={series}
      showLastYear={false}
      height={300}
      mode={mode}
      lang={lang}
    />
  );
}
