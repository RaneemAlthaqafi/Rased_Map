"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { RasedHeader } from "@/features/rased/components/RasedHeader";
import { NationwideKpiBar } from "@/features/rased/components/NationwideKpiBar";
import { RasedMap } from "@/features/rased/components/RasedMap";
import { OperationalPanel } from "@/features/rased/components/OperationalPanel";
import { TimeframeStrip } from "@/features/rased/components/TimeframeStrip";
import { useRealData } from "@/features/rased/api/useRealData";
import type {
  CongestionFilter,
  DateRange,
  PanelSegment,
  PortOperationalState,
  Timeframe,
} from "@/features/rased/types";

function todayKey(): string {
  return new Date().toISOString().slice(0, 10);
}

export default function RasedPage() {
  const { ports, snapshots, buildState, backendReady } = useRealData();

  const [selectedPortCd, setSelectedPortCd] = useState<string | null>(null);
  const [timeframe, setTimeframe] = useState<Timeframe>("week");
  const [dateRange, setDateRange] = useState<DateRange | null>(null);
  const [selectedDate, setSelectedDate] = useState<string>(todayKey);
  const [congestionFilter, setCongestionFilter] = useState<CongestionFilter>("all");
  const [panelSegment, setPanelSegment] = useState<PanelSegment>("general");
  const [resetToken, setResetToken] = useState(0);

  // Operational state — async because it may fetch from the API.
  const [operationalState, setOperationalState] = useState<PortOperationalState | null>(null);
  useEffect(() => {
    let cancelled = false;
    if (!selectedPortCd) {
      setOperationalState(null);
      return;
    }
    buildState(selectedPortCd, timeframe, selectedDate).then((s) => {
      if (!cancelled) setOperationalState(s);
    });
    return () => { cancelled = true; };
  }, [selectedPortCd, timeframe, selectedDate, buildState]);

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
    [snapshots]
  );

  return (
    <div className="rased-shell">
      <RasedHeader />
      {backendReady && (
        <div className="rased-data-badge">
          LIVE DATA
        </div>
      )}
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
