"use client";

import { useCallback, useMemo, useState } from "react";
import { RasedHeader } from "@/features/rased/components/RasedHeader";
import { NationwideKpiBar } from "@/features/rased/components/NationwideKpiBar";
import { RasedMap } from "@/features/rased/components/RasedMap";
import { OperationalPanel } from "@/features/rased/components/OperationalPanel";
import { TimeframeStrip } from "@/features/rased/components/TimeframeStrip";
import {
  usePorts,
  useAllPortSnapshots,
  usePortOperationalState,
} from "@/features/rased/api/useRased";
import type {
  CongestionFilter,
  DateRange,
  PanelSegment,
  Timeframe,
} from "@/features/rased/types";

function todayKey(): string {
  return new Date().toISOString().slice(0, 10);
}

export default function RasedPage() {
  const ports = usePorts();
  const { snapshots, lastTick } = useAllPortSnapshots();

  const [selectedPortCd, setSelectedPortCd] = useState<string | null>(null);
  const [timeframe, setTimeframe] = useState<Timeframe>("week");
  const [dateRange, setDateRange] = useState<DateRange | null>(null);
  const [selectedDate, setSelectedDate] = useState<string>(todayKey);
  const [congestionFilter, setCongestionFilter] = useState<CongestionFilter>("all");
  const [panelSegment, setPanelSegment] = useState<PanelSegment>("general");
  // Bumps whenever the user triggers "reset view" so the map can fly home.
  const [resetToken, setResetToken] = useState(0);

  const operationalState = usePortOperationalState(
    selectedPortCd,
    timeframe,
    selectedDate
  );

  const selectedPort = useMemo(
    () => (selectedPortCd ? ports.find((p) => p.portCd === selectedPortCd) : null),
    [selectedPortCd, ports]
  );

  const handleSelect = useCallback((cd: string | null) => {
    setSelectedPortCd(cd);
    if (cd) {
      setSelectedDate(todayKey());
      setPanelSegment("general");
    }
  }, []);

  const lastUpdatedAt = useMemo(
    () => (snapshots[0]?.lastUpdatedAt ?? null),
    [snapshots, lastTick]   // eslint-disable-line react-hooks/exhaustive-deps
  );

  return (
    <div className="rased-shell">
      <RasedHeader />
      <NationwideKpiBar
        snapshots={snapshots}
        timeframe={timeframe}
        onTimeframe={setTimeframe}
        congestionFilter={congestionFilter}
        onCongestion={setCongestionFilter}
        dateRange={dateRange}
        onDateRange={setDateRange}
      />

      <main className="rased-main">
        <RasedMap
          ports={ports}
          snapshots={snapshots}
          selectedPortCd={selectedPortCd}
          onPortSelect={handleSelect}
          congestionFilter={congestionFilter}
          resetToken={resetToken}
        />

        {/* Left sliding panel — inside the same page, never a modal */}
        <div className={`rased-panel-slot ${selectedPort ? "is-open" : ""}`}>
          {selectedPort && operationalState && (
            <OperationalPanel
              port={selectedPort}
              state={operationalState}
              timeframe={timeframe}
              onTimeframe={setTimeframe}
              selectedDate={selectedDate}
              onSelectDate={setSelectedDate}
              segment={panelSegment}
              onSegmentChange={setPanelSegment}
              dateRange={dateRange}
              onResetView={() => {
                setSelectedPortCd(null);
                setCongestionFilter("all");
                setDateRange(null);
                setPanelSegment("general");
                setResetToken((n) => n + 1);
              }}
              onClose={() => setSelectedPortCd(null)}
            />
          )}
        </div>

        <TimeframeStrip lastUpdatedAt={lastUpdatedAt} />
      </main>
    </div>
  );
}
