import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, ScrollView, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { useEvents, useForecast, usePortsSummary } from "@/api/queries";
import type { TrafficGroup } from "@/api/types";
import { AppHeader } from "@/components/AppHeader";
import { FreshnessBar } from "@/components/FreshnessBar";
import { GroupTabs } from "@/components/GroupTabs";
import { EventList } from "@/components/EventList";
import { ForecastChart } from "@/components/charts/ForecastChart";
import { todayYmd, windowAround } from "@/domain/dates";
import { formatCompact, formatDateFull, formatPercent, formatWeekdayShort } from "@/domain/format";
import { buildForecastSeries, transformPortSummary } from "@/domain/transforms";
import type { Lang } from "@/i18n";
import { colorForGroup } from "@/theme/tokens";
import { useTheme } from "@/theme/ThemeProvider";
import { AppText } from "@/ui/Text";
import { Badge } from "@/ui/Badge";
import { Card } from "@/ui/Card";
import { EmptyState } from "@/ui/EmptyState";
import { KpiStat } from "@/ui/KpiStat";

export default function PortDetailScreen() {
  const theme = useTheme();
  const router = useRouter();
  const { t, i18n } = useTranslation();
  const lang = i18n.language as Lang;
  const { portCd } = useLocalSearchParams<{ portCd: string }>();
  const portCode = Number(portCd);

  const [group, setGroup] = useState<TrafficGroup>(1);

  const { data: summaries } = usePortsSummary();
  const summary = summaries?.find((s) => s.port_cd === portCode);
  const card = summary ? transformPortSummary(summary) : null;

  const today = useMemo(() => summary?.today_date ?? todayYmd(), [summary]);
  const win = useMemo(() => windowAround(today, 21, 14), [today]);

  const { data: forecast, isLoading: forecastLoading } = useForecast({
    port_cd: portCode,
    group,
    date_from: win.from,
    date_to: win.to,
  });
  const series = useMemo(
    () => (forecast ? buildForecastSeries(forecast, today) : []),
    [forecast, today],
  );

  const { data: events } = useEvents({ port_cd: portCode, date_from: win.from, date_to: win.to });

  const name = card ? (lang === "ar" ? card.nameAr : card.nameEn) : String(portCd);
  const accent = colorForGroup(group);

  // Recent observed days (most recent first), derived from the series actuals.
  const recentDays = useMemo(
    () => series.filter((p) => p.actual != null).slice(-7).reverse(),
    [series],
  );

  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: theme.colors.background }}>
      <AppHeader title={name} subtitle={card?.todayDate ? formatDateFull(card.todayDate, lang) : undefined} onBack={() => router.back()} />
      <FreshnessBar />

      <ScrollView contentContainerStyle={{ padding: theme.spacing.lg, gap: theme.spacing.lg }}>
        {/* Summary KPIs */}
        <Card>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: theme.spacing.xl, rowGap: theme.spacing.md }}>
            <KpiStat
              label={`${t("common.today")} · ${t("common.passengers")}`}
              value={formatCompact(card?.actualPassenger ?? card?.predictedPassenger ?? null, lang)}
              accent={colorForGroup(1)}
              hint={card?.actualPassenger != null ? t("common.actual") : t("common.predicted")}
              muted={!card?.hasData}
            />
            <KpiStat
              label={`${t("common.today")} · ${t("common.cargo")}`}
              value={formatCompact(card?.actualCargo ?? card?.predictedCargo ?? null, lang)}
              accent={colorForGroup(3)}
              hint={card?.actualCargo != null ? t("common.actual") : t("common.predicted")}
              muted={!card?.hasData}
            />
            <KpiStat
              label={t("port.capacityUtilization")}
              value={formatPercent(card?.capacityUtilizationPct ?? null, lang)}
              muted={card?.capacityUtilizationPct == null}
            />
            <KpiStat
              label={t("port.avgDaily")}
              value={formatCompact(card?.avgDaily ?? null, lang)}
              muted={card?.avgDaily == null}
            />
          </View>
        </Card>

        {/* Forecast */}
        <Card>
          <View style={{ gap: theme.spacing.md }}>
            <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
              <AppText variant="h3" align="start">
                {t("port.forecast")}
              </AppText>
              <Badge label={t(`groups.${group}`)} dotColor={accent} />
            </View>
            <GroupTabs value={group} onChange={setGroup} />
            {forecastLoading && series.length === 0 ? (
              <EmptyState title={t("common.loading")} loading />
            ) : series.length === 0 ? (
              <EmptyState title={t("common.noData")} subtitle={t("port.historyUnavailable")} />
            ) : (
              <ForecastChart series={series} color={accent} />
            )}
          </View>
        </Card>

        {/* Recent days */}
        {recentDays.length > 0 ? (
          <Card>
            <View style={{ gap: theme.spacing.md }}>
              <AppText variant="h3" align="start">
                {t("port.recentDays")}
              </AppText>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: theme.spacing.sm }}>
                {recentDays.map((p) => (
                  <Pressable
                    key={p.date}
                    onPress={() => router.push(`/port/${portCd}/day/${p.date}`)}
                    style={{
                      paddingVertical: theme.spacing.sm,
                      paddingHorizontal: theme.spacing.md,
                      borderRadius: theme.radius.sm,
                      backgroundColor: theme.colors.surface,
                      borderWidth: 1,
                      borderColor: theme.colors.border,
                      minWidth: 76,
                      gap: 2,
                    }}
                  >
                    <AppText variant="meta" tone="muted">
                      {formatWeekdayShort(p.date, lang)}
                    </AppText>
                    <AppText variant="bodyStrong" tabular>
                      {formatCompact(p.actual, lang)}
                    </AppText>
                  </Pressable>
                ))}
              </View>
            </View>
          </Card>
        ) : null}

        {/* Day details entry */}
        <Pressable onPress={() => router.push(`/port/${portCd}/day/${today}`)}>
          <Card style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
            <AppText variant="bodyStrong">{t("port.viewDay")}</AppText>
            <AppText variant="body" tone="secondary">
              {formatDateFull(today, lang)}
            </AppText>
          </Card>
        </Pressable>

        {/* Events */}
        {events && events.length > 0 ? (
          <Card>
            <View style={{ gap: theme.spacing.md }}>
              <AppText variant="h3" align="start">
                {t("port.events")}
              </AppText>
              <EventList events={events} />
            </View>
          </Card>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}
