"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { RasedHeader } from "@/features/rased/components/RasedHeader";
import { NationwideKpiBar } from "@/features/rased/components/NationwideKpiBar";
import { RasedMap } from "@/features/rased/components/RasedMap";
import { OperationalPanel } from "@/features/rased/components/OperationalPanel";
import { DayDetailsPanel } from "@/features/rased/components/DayDetailsPanel";
import { QmoResourceDetailsPanel } from "@/features/rased/components/QmoResourceDetailsPanel";
import { QmoAssistantPanel } from "@/features/rased/components/QmoAssistantLauncher";
import { TimeframeStrip } from "@/features/rased/components/TimeframeStrip";
import { RasedOnboarding } from "@/features/rased/components/RasedOnboarding";
import { useRealData } from "@/features/rased/api/useRealData";
import { RasedAuthGate } from "@/lib/auth/RasedAuthGate";
import { fetchForecast, type ForecastPoint } from "@/lib/api/rased-api";
import { useI18n } from "@/lib/i18n/context";
import { trafficGroupFromSegment } from "@/features/rased/lib/trafficFilters";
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

function passengerSegment(direction: 1 | 2): PanelSegment {
  return direction === 2 ? "car_out" : "car_in";
}

function cargoSegment(direction: 3 | 4): PanelSegment {
  return direction === 4 ? "truck_out" : "truck_in";
}

type RasedUiDensity = "standard" | "wide" | "executive";

function getRasedUiDensity(): RasedUiDensity {
  if (typeof window === "undefined") return "standard";
  const width = window.innerWidth;
  // Browser chrome reduces innerHeight on real Edge/Windows devices. Use the
  // physical screen height as a floor so a 2560x1440 monitor keeps the approved
  // enlarged baseline even when the tab bar is visible.
  const screenHeight = window.screen?.height ?? 0;
  const height = Math.max(window.innerHeight, screenHeight);
  const area = width * height;

  // 2560x1440 is the approved enlarged baseline. Wider screens with the same
  // height keep that baseline instead of switching into a layout that squeezes
  // the map. True executive density is reserved for taller 4K-style canvases.
  if (height >= 1600 && (width >= 3300 || area >= 5_200_000)) {
    return "executive";
  }

  if (height >= 1400 && (width >= 2560 || area >= 3_600_000)) {
    return "wide";
  }

  return "standard";
}

export default function RasedPage() {
  return (
    <RasedAuthGate>
      <RasedPageContent />
    </RasedAuthGate>
  );
}

function RasedPageContent() {
  const { ports, snapshots, buildState } = useRealData();
  const { lang } = useI18n();

  const [mounted, setMounted] = useState(false);
  const [selectedPortCd, setSelectedPortCd] = useState<string | null>(null);
  const [timeframe, setTimeframe] = useState<Timeframe>("month");
  const [dateRange, setDateRange] = useState<DateRange | null>(null);
  const [selectedDate, setSelectedDate] = useState<string>(todayKey);
  const [congestionFilter, setCongestionFilter] = useState<CongestionFilter>("all");
  const [panelSegment, setPanelSegment] = useState<PanelSegment>("general");
  const [passengerDirection, setPassengerDirection] = useState<1 | 2>(1);
  const [cargoDirection, setCargoDirection] = useState<3 | 4>(3);
  const [resetToken, setResetToken] = useState(0);
  const [shellTheme, setShellTheme] = useState<"dark" | "light">("dark");
  const [uiDensity, setUiDensity] = useState<RasedUiDensity>("standard");

  // Day-details side panel — opens on chart click in General tab. The `kind`
  // remembers which chart was clicked so the panel only shows that family
  // (passenger groups 1+2 or cargo groups 3+4), not all four.
  type DayDetailKind = "passenger" | "cargo" | "all";
  type DayDetailGroup = 1 | 2 | 3 | 4;
  const [dayDetailDate, setDayDetailDate] = useState<string | null>(null);
  const [dayDetailKind, setDayDetailKind] = useState<DayDetailKind>("all");
  const [dayDetailGroup, setDayDetailGroup] = useState<DayDetailGroup | null>(null);
  const [resourceDetailOpen, setResourceDetailOpen] = useState(false);
  const [qmoAssistantOpen, setQmoAssistantOpen] = useState(false);
  const [forecastRowsForPort, setForecastRowsForPort] = useState<ForecastPoint[]>([]);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    const updateDensity = () => {
      setUiDensity(getRasedUiDensity());
    };

    updateDensity();
    window.addEventListener("resize", updateDensity);
    window.visualViewport?.addEventListener("resize", updateDensity);
    return () => {
      window.removeEventListener("resize", updateDensity);
      window.visualViewport?.removeEventListener("resize", updateDensity);
    };
  }, []);

  // Mirror the OperationalPanel's forecast fetch so the day-details panel can
  // re-use the data without firing another network round-trip. Honours the
  // From/To filter if set; otherwise caps to the last ~30 days.
  useEffect(() => {
    if (!selectedPortCd) { setForecastRowsForPort([]); return; }
    const portCdNum = parseInt(selectedPortCd, 10);
    if (!Number.isFinite(portCdNum)) { setForecastRowsForPort([]); return; }
    let cancelled = false;
    let date_from: string;
    let date_to: string | undefined;
    if (dateRange?.from) {
      date_from = dateRange.from;
      date_to = dateRange.to || undefined;
    } else {
      const today = new Date();
      const fromD = new Date(today);
      fromD.setUTCDate(today.getUTCDate() - 30);
      date_from = fromD.toISOString().slice(0, 10);
    }
    fetchForecast({ port_cd: portCdNum, date_from, date_to })
      .then((rows) => { if (!cancelled) setForecastRowsForPort(rows); })
      .catch(() => { if (!cancelled) setForecastRowsForPort([]); });
    return () => { cancelled = true; };
  }, [selectedPortCd, dateRange?.from, dateRange?.to]);

  // Operational state — async because it may fetch from the API.
  const [operationalState, setOperationalState] = useState<PortOperationalState | null>(null);
  useEffect(() => {
    let cancelled = false;
    if (!selectedPortCd) {
      setOperationalState(null);
      return;
    }
    setOperationalState(null);
    buildState(selectedPortCd, timeframe, selectedDate).then((s) => {
      if (!cancelled) setOperationalState(s);
    });
    return () => { cancelled = true; };
  }, [selectedPortCd, timeframe, selectedDate, buildState]);

  const selectedPort = useMemo(
    () => (selectedPortCd ? ports.find((p) => p.portCd === selectedPortCd) : null),
    [selectedPortCd, ports]
  );
  const selectedOperationalState =
    selectedPort && operationalState?.portCd === selectedPort.portCd
      ? operationalState
      : null;
  const activeTrafficGroup = useMemo(
    () => trafficGroupFromSegment(panelSegment, passengerDirection),
    [panelSegment, passengerDirection],
  );
  const isLeftRailOpen = !!selectedPort;
  const activeDayDetailGroup =
    dayDetailGroup ??
    (dayDetailKind === "passenger" ? passengerDirection :
     dayDetailKind === "cargo" ? cargoDirection :
     null);

  const getActiveDayDetailTarget = useCallback((): { kind: DayDetailKind; group: DayDetailGroup } => {
    if (panelSegment === "truck_in") return { kind: "cargo", group: 3 };
    if (panelSegment === "truck_out") return { kind: "cargo", group: 4 };
    if (panelSegment === "car_out") return { kind: "passenger", group: 2 };
    return { kind: "passenger", group: passengerDirection };
  }, [panelSegment, passengerDirection]);
  const fallbackDayDetailTarget = getActiveDayDetailTarget();
  const leftRailDayDetailDate =
    selectedPort && timeframe !== "day" && !resourceDetailOpen && !qmoAssistantOpen
      ? (dayDetailDate ?? selectedDate ?? todayKey())
      : null;
  const leftRailDayDetailKind = dayDetailDate ? dayDetailKind : fallbackDayDetailTarget.kind;
  const leftRailDayDetailGroup = dayDetailDate ? activeDayDetailGroup : fallbackDayDetailTarget.group;

  const openLeftRailDefault = useCallback((date = selectedDate || todayKey(), frame = timeframe) => {
    if (frame === "day") {
      setSelectedDate(date);
      setDayDetailDate(null);
      setDayDetailGroup(null);
      setQmoAssistantOpen(false);
      setResourceDetailOpen(true);
      return;
    }

    const target = getActiveDayDetailTarget();
    setResourceDetailOpen(false);
    setQmoAssistantOpen(false);
    setDayDetailDate(date);
    setDayDetailKind(target.kind);
    setDayDetailGroup(target.group);
  }, [getActiveDayDetailTarget, selectedDate, timeframe]);

  const handleTimeframeChange = useCallback((next: Timeframe) => {
    setTimeframe(next);
    if (selectedPortCd) {
      openLeftRailDefault(selectedDate || todayKey(), next);
    }
  }, [openLeftRailDefault, selectedDate, selectedPortCd]);

  const handleDateRangeChange = useCallback((range: DateRange | null) => {
    setDateRange(range);
    const nextDate = range?.to || range?.from || todayKey();
    setSelectedDate(nextDate);

    if (!selectedPortCd) return;

    if (timeframe === "day") {
      setDayDetailDate(null);
      setDayDetailGroup(null);
      setQmoAssistantOpen(false);
      setResourceDetailOpen(true);
      return;
    }

    if (dayDetailDate) {
      setDayDetailDate(nextDate);
    }
  }, [dayDetailDate, selectedPortCd, timeframe]);

  const handleSelect = useCallback((cd: string | null) => {
    setSelectedPortCd(cd);
    if (cd) {
      const activeDate = dateRange?.to || dateRange?.from || todayKey();
      setSelectedDate(activeDate);
      setPanelSegment(passengerSegment(passengerDirection));
      setDayDetailKind("passenger");
      setDayDetailGroup(passengerDirection);
      setQmoAssistantOpen(false);
      if (timeframe === "day") {
        setDayDetailDate(null);
        setDayDetailGroup(null);
        setResourceDetailOpen(true);
      } else {
        setDayDetailDate(activeDate);
        setResourceDetailOpen(false);
      }
    } else {
      setDayDetailDate(null);
      setDayDetailGroup(null);
      setResourceDetailOpen(false);
      setQmoAssistantOpen(false);
    }
  }, [dateRange?.from, dateRange?.to, passengerDirection, timeframe]);

  const handlePrepareResourceStatusTour = useCallback(() => {
    const samplePort =
      selectedPortCd ??
      ports.find((port) => port.portCd === "35")?.portCd ??
      ports[0]?.portCd ??
      null;

    if (samplePort && samplePort !== selectedPortCd) {
      handleSelect(samplePort);
    } else if (samplePort) {
      setPanelSegment("general");
    }

    setDayDetailDate(null);
    setDayDetailGroup(null);
    setResourceDetailOpen(false);
    setQmoAssistantOpen(false);
  }, [handleSelect, ports, selectedPortCd]);

  const handlePassengerDirectionChange = useCallback((direction: 1 | 2) => {
    setPassengerDirection(direction);
    setPanelSegment(passengerSegment(direction));
    if (dayDetailDate) {
      setResourceDetailOpen(false);
      setQmoAssistantOpen(false);
      setDayDetailKind("passenger");
      setDayDetailGroup(direction);
    }
  }, [dayDetailDate]);

  const handleCargoDirectionChange = useCallback((direction: 3 | 4) => {
    setCargoDirection(direction);
    setPanelSegment(cargoSegment(direction));
    if (dayDetailDate) {
      setResourceDetailOpen(false);
      setQmoAssistantOpen(false);
      setDayDetailKind("cargo");
      setDayDetailGroup(direction);
    }
  }, [dayDetailDate]);

  // Close auxiliary panels only when the selected port is cleared. Segment
  // changes are controlled by the top flow filters and should keep the left
  // detail rail visible.
  useEffect(() => {
    if (selectedPortCd) return;
    setDayDetailDate(null);
    setDayDetailGroup(null);
    setResourceDetailOpen(false);
    setQmoAssistantOpen(false);
  }, [selectedPortCd]);

  const lastUpdatedAt = useMemo(
    () => (snapshots[0]?.lastUpdatedAt ?? null),
    [snapshots]
  );

  if (!mounted) {
    return (
      <div className={`rased-shell rased-redesign-v02 rased-shell-${shellTheme} rased-density-${uiDensity}`}>
        <RasedHeader />
        <main className="rased-main">
          <div className="rased-hydration-loading" aria-hidden="true">
            <div className="rased-spinner" />
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className={`rased-shell rased-redesign-v02 rased-shell-${shellTheme} rased-density-${uiDensity}`}>
      <RasedHeader />
      <NationwideKpiBar
        snapshots={snapshots}
        timeframe={timeframe}
        onTimeframe={handleTimeframeChange}
        congestionFilter={congestionFilter}
        onCongestion={setCongestionFilter}
        dateRange={dateRange}
        onDateRange={handleDateRangeChange}
        selectedPortCd={selectedPortCd}
        panelSegment={panelSegment}
        onPanelSegmentChange={setPanelSegment}
        passengerDirection={passengerDirection}
        onPassengerDirectionChange={handlePassengerDirectionChange}
        cargoDirection={cargoDirection}
        onCargoDirectionChange={handleCargoDirectionChange}
      />

      <main className={`rased-main ${selectedPort ? "has-selected-port" : ""} ${isLeftRailOpen ? "has-left-rail" : ""}`}>
        <RasedMap
          ports={ports}
          snapshots={snapshots}
          selectedPortCd={selectedPortCd}
          onPortSelect={handleSelect}
          congestionFilter={congestionFilter}
          resetToken={resetToken}
          onThemeChange={setShellTheme}
        />

        <div className={`rased-panel-slot ${selectedPort ? "is-open" : ""}`}>
          {selectedPort && (
            <OperationalPanel
              key={`${selectedPort.portCd}-${selectedOperationalState ? "ready" : "loading"}`}
              port={selectedPort}
              state={selectedOperationalState}
              timeframe={timeframe}
              onTimeframe={handleTimeframeChange}
              selectedDate={selectedDate}
              onSelectDate={setSelectedDate}
              segment={panelSegment}
              onSegmentChange={setPanelSegment}
              passengerDirection={passengerDirection}
              onPassengerDirectionChange={handlePassengerDirectionChange}
              cargoDirection={cargoDirection}
              onCargoDirectionChange={handleCargoDirectionChange}
              dateRange={dateRange}
              chartMode={shellTheme}
              onDayClick={(d, k, g) => {
                if (timeframe === "day") {
                  setSelectedDate(d);
                  setDayDetailDate(null);
                  setDayDetailGroup(null);
                  setQmoAssistantOpen(false);
                  setResourceDetailOpen(true);
                  return;
                }

                setResourceDetailOpen(false);
                setQmoAssistantOpen(false);
                setDayDetailDate(d);
                setDayDetailKind(k ?? "all");
                setDayDetailGroup(g ?? null);
              }}
              onOpenResourceStatus={() => {
                setDayDetailDate(null);
                setDayDetailGroup(null);
                setQmoAssistantOpen(false);
                setResourceDetailOpen(true);
              }}
              onOpenQmoAssistant={() => {
                setDayDetailDate(null);
                setDayDetailGroup(null);
                setResourceDetailOpen(false);
                setQmoAssistantOpen(true);
              }}
              onResetView={() => {
                setSelectedPortCd(null);
                setCongestionFilter("all");
                setDateRange(null);
                setSelectedDate(todayKey());
                setPanelSegment("general");
                setResourceDetailOpen(false);
                setQmoAssistantOpen(false);
                setResetToken((n) => n + 1);
              }}
              onClose={() => setSelectedPortCd(null)}
            />
          )}
        </div>

        {isLeftRailOpen && selectedPort ? (
          <div className="rased-context-left-rail rased-physical-left-rail is-open">
            {leftRailDayDetailDate && (
              <DayDetailsPanel
                port={selectedPort}
                date={leftRailDayDetailDate}
                forecastRows={forecastRowsForPort}
                kind={leftRailDayDetailKind}
                activeGroup={leftRailDayDetailGroup}
                chartMode={shellTheme}
                lang={lang}
                onOpenResourceDetails={(dateForResources) => {
                  setSelectedDate(dateForResources);
                  setDayDetailDate(null);
                  setDayDetailGroup(null);
                  setQmoAssistantOpen(false);
                  setResourceDetailOpen(true);
                }}
                onClose={() => openLeftRailDefault(selectedDate || todayKey())}
              />
            )}

            {resourceDetailOpen && (
              <QmoResourceDetailsPanel
                port={selectedPort}
                selectedDate={selectedDate}
                activeGroup={activeTrafficGroup}
                lang={lang}
                onClose={() => openLeftRailDefault(selectedDate || todayKey())}
              />
            )}

            {qmoAssistantOpen && (
              <QmoAssistantPanel
                key={`${selectedPort.portCd}-${selectedDate}`}
                port={selectedPort}
                selectedDate={selectedDate}
                lang={lang}
                onClose={() => openLeftRailDefault(selectedDate || todayKey())}
              />
            )}
          </div>
        ) : null}

        <TimeframeStrip lastUpdatedAt={lastUpdatedAt} />
        <RasedOnboarding
          hasSelectedPort={!!selectedPortCd}
          onPrepareResourceStatus={handlePrepareResourceStatusTour}
          onOpenSamplePort={() => {
            const samplePort =
              selectedPortCd ??
              ports.find((port) => port.portCd === "35")?.portCd ??
              ports[0]?.portCd ??
              null;
            if (samplePort) handleSelect(samplePort);
          }}
        />
      </main>
    </div>
  );
}
