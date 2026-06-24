import { useRouter } from "expo-router";
import React, { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { FlatList, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { usePortsSummary } from "@/api/queries";
import { AppHeader } from "@/components/AppHeader";
import { FreshnessBar } from "@/components/FreshnessBar";
import { KpiStrip } from "@/components/KpiStrip";
import { PortListItem } from "@/components/PortListItem";
import { RasedMap } from "@/components/RasedMap";
import { congestionText } from "@/domain/format";
import { buildPortCards } from "@/domain/transforms";
import type { CongestionFilter, CongestionLevel } from "@/domain/congestion";
import type { Lang } from "@/i18n";
import { useTheme } from "@/theme/ThemeProvider";
import { EmptyState } from "@/ui/EmptyState";
import { Input } from "@/ui/Input";
import { SegmentedControl } from "@/ui/SegmentedControl";

export default function OverviewScreen() {
  const theme = useTheme();
  const router = useRouter();
  const { t, i18n } = useTranslation();
  const lang = i18n.language as Lang;

  const { data: summaries, isLoading, isError, refetch } = usePortsSummary();
  const cards = useMemo(() => buildPortCards(summaries), [summaries]);

  const [filter, setFilter] = useState<CongestionFilter>("all");
  const [search, setSearch] = useState("");

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return cards.filter((c) => {
      if (filter !== "all" && c.congestionLevel !== filter) return false;
      if (!q) return true;
      return c.nameAr.toLowerCase().includes(q) || c.nameEn.toLowerCase().includes(q) || c.portCd.includes(q);
    });
  }, [cards, filter, search]);

  const filterOptions: { value: CongestionFilter; label: string; color?: string }[] = [
    { value: "all", label: t("common.all") },
    ...(["low", "moderate", "high", "severe"] as CongestionLevel[]).map((lvl) => ({
      value: lvl,
      label: congestionText(lvl, lang),
    })),
  ];

  const goToPort = (portCd: string) => router.push(`/port/${portCd}`);

  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: theme.colors.background }}>
      <AppHeader title={t("overview.title")} subtitle={t("app.tagline")} />
      <FreshnessBar />

      <View style={{ height: "36%" }}>
        <RasedMap cards={cards} onSelectPort={goToPort} />
      </View>

      <View style={{ flex: 1, padding: theme.spacing.lg, gap: theme.spacing.md }}>
        <KpiStrip cards={cards} />

        <SegmentedControl options={filterOptions} value={filter} onChange={setFilter} />

        <Input
          placeholder={t("overview.searchPorts")}
          value={search}
          onChangeText={setSearch}
          autoCapitalize="none"
        />

        {isError && !summaries ? (
          <EmptyState
            title={t("errors.network")}
            retryLabel={t("common.retry")}
            onRetry={() => void refetch()}
          />
        ) : (
          <FlatList
            data={filtered}
            keyExtractor={(c) => c.portCd}
            renderItem={({ item }) => <PortListItem card={item} onPress={goToPort} />}
            ItemSeparatorComponent={() => <View style={{ height: theme.spacing.sm }} />}
            contentContainerStyle={{ paddingBottom: theme.spacing["3xl"] }}
            showsVerticalScrollIndicator={false}
            ListEmptyComponent={
              <EmptyState title={isLoading ? t("common.loading") : t("common.noData")} loading={isLoading} />
            }
          />
        )}
      </View>
    </SafeAreaView>
  );
}
