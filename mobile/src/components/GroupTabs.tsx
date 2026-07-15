import React from "react";
import { useTranslation } from "react-i18next";

import type { TrafficGroup } from "@/api/types";
import { colorForGroup } from "@/theme/tokens";
import { SegmentedControl } from "@/ui/SegmentedControl";

export interface GroupTabsProps {
  value: TrafficGroup;
  onChange: (group: TrafficGroup) => void;
}

/** Segmented control over the four traffic groups (pax in/out, cargo in/out). */
export function GroupTabs({ value, onChange }: GroupTabsProps) {
  const { t } = useTranslation();
  const options = ([1, 2, 3, 4] as TrafficGroup[]).map((g) => ({
    value: g,
    label: t(`groups.${g}`),
    color: colorForGroup(g),
  }));
  return <SegmentedControl options={options} value={value} onChange={onChange} />;
}
