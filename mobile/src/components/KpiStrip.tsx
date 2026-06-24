import React, { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { ScrollView, View } from "react-native";

import { formatCompact, formatPercent } from "@/domain/format";
import type { PortCardVM } from "@/domain/transforms";
import type { Lang } from "@/i18n";
import { useTheme } from "@/theme/ThemeProvider";
import { Card } from "@/ui/Card";
import { KpiStat } from "@/ui/KpiStat";

export interface KpiStripProps {
  cards: PortCardVM[];
}

/** Nationwide KPI summary derived from the per-port cards. */
export function KpiStrip({ cards }: KpiStripProps) {
  const theme = useTheme();
  const { t, i18n } = useTranslation();
  const lang = i18n.language as Lang;

  const stats = useMemo(() => {
    const withData = cards.filter((c) => c.hasData);
    const totalToday = withData.reduce((sum, c) => sum + (c.totalToday ?? 0), 0);
    const utils = withData
      .map((c) => c.capacityUtilizationPct)
      .filter((v): v is number => v != null);
    const avgUtil = utils.length ? utils.reduce((a, b) => a + b, 0) / utils.length : null;
    const busiest = withData.reduce<PortCardVM | null>((best, c) => {
      if (c.congestionScore == null) return best;
      if (!best || (best.congestionScore ?? -1) < c.congestionScore) return c;
      return best;
    }, null);
    return { totalToday, avgUtil, busiest, portCount: withData.length };
  }, [cards]);

  return (
    <Card style={{ paddingVertical: theme.spacing.md }}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ gap: theme.spacing["2xl"], paddingHorizontal: theme.spacing.xs }}
      >
        <KpiStat
          label={t("overview.kpiTotalToday")}
          value={formatCompact(stats.totalToday, lang)}
          accent={theme.colors.accent}
        />
        <View style={{ width: 1, backgroundColor: theme.colors.border }} />
        <KpiStat
          label={t("overview.kpiBusiest")}
          value={stats.busiest ? (lang === "ar" ? stats.busiest.nameAr : stats.busiest.nameEn) : "—"}
        />
        <View style={{ width: 1, backgroundColor: theme.colors.border }} />
        <KpiStat label={t("overview.kpiPorts")} value={String(stats.portCount)} />
        <View style={{ width: 1, backgroundColor: theme.colors.border }} />
        <KpiStat
          label={t("overview.kpiAvgUtilization")}
          value={formatPercent(stats.avgUtil, lang)}
          muted={stats.avgUtil == null}
        />
      </ScrollView>
    </Card>
  );
}
