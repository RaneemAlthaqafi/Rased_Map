import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { ScrollView, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { useEvents, useHourlyForecast } from "@/api/queries";
import type { TrafficGroup } from "@/api/types";
import { AppHeader } from "@/components/AppHeader";
import { EventList } from "@/components/EventList";
import { GroupTabs } from "@/components/GroupTabs";
import { HourlyChart } from "@/components/charts/HourlyChart";
import { todayYmd } from "@/domain/dates";
import { formatCompact, formatDateFull, formatHour } from "@/domain/format";
import { portName } from "@/domain/ports";
import { buildDayDetail } from "@/domain/transforms";
import type { Lang } from "@/i18n";
import { colorForGroup } from "@/theme/tokens";
import { useTheme } from "@/theme/ThemeProvider";
import { AppText } from "@/ui/Text";
import { Badge } from "@/ui/Badge";
import { Card } from "@/ui/Card";
import { EmptyState } from "@/ui/EmptyState";
import { KpiStat } from "@/ui/KpiStat";

export default function DayDetailScreen() {
  const theme = useTheme();
  const router = useRouter();
  const { t, i18n } = useTranslation();
  const lang = i18n.language as Lang;
  const { portCd, date } = useLocalSearchParams<{ portCd: string; date: string }>();
  const portCode = Number(portCd);

  const [group, setGroup] = useState<TrafficGroup>(1);
  const accent = colorForGroup(group);
  const isPrediction = date >= todayYmd();

  const { data: hourly, isLoading } = useHourlyForecast(portCode, group, date);
  const detail = useMemo(
    () => (hourly ? buildDayDetail(hourly, date, group) : null),
    [hourly, date, group],
  );

  const { data: events } = useEvents({ port_cd: portCode, date });

  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: theme.colors.background }}>
      <AppHeader
        title={t("day.title")}
        subtitle={`${portName(portCd, lang)} · ${formatDateFull(date, lang)}`}
        onBack={() => router.back()}
      />

      <ScrollView contentContainerStyle={{ padding: theme.spacing.lg, gap: theme.spacing.lg }}>
        {isPrediction ? (
          <Badge label={t("day.predictionOnly")} bg={theme.colors.surfaceStrong} dotColor={theme.colors.warning} />
        ) : null}

        <Card>
          <View style={{ gap: theme.spacing.md }}>
            <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
              <AppText variant="h3" align="start">
                {t("day.hourly")}
              </AppText>
              <Badge label={t(`groups.${group}`)} dotColor={accent} />
            </View>
            <GroupTabs value={group} onChange={setGroup} />

            {isLoading && !detail ? (
              <EmptyState title={t("common.loading")} loading />
            ) : !detail || detail.total == null ? (
              <EmptyState title={t("common.noData")} subtitle={t("port.historyUnavailable")} />
            ) : (
              <>
                <HourlyChart hours={detail.hours} peakHour={detail.peakHour} color={accent} />
                <View style={{ flexDirection: "row", gap: theme.spacing.xl }}>
                  <KpiStat
                    label={t("day.peakHours")}
                    value={detail.peakHour != null ? formatHour(detail.peakHour, lang) : "—"}
                    accent={accent}
                  />
                  <KpiStat label={t("common.predicted")} value={formatCompact(detail.total, lang)} />
                </View>
              </>
            )}
          </View>
        </Card>

        {events && events.length > 0 ? (
          <Card>
            <View style={{ gap: theme.spacing.md }}>
              <AppText variant="h3" align="start">
                {t("port.events")}
              </AppText>
              <EventList events={events} hideDate />
            </View>
          </Card>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}
