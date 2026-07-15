"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { RasedHeader } from "./RasedHeader";
import { NationwideKpiBar } from "./NationwideKpiBar";
import { RasedMap } from "./RasedMap";
import { RasedDashboard } from "./RasedDashboard";
import { TimeframeStrip } from "./TimeframeStrip";
import { RasedOnboarding } from "./RasedOnboarding";
import { useRealData } from "../api/useRealData";
import { getRasedAuthUser } from "@/lib/auth/rased-auth";
import { useI18n } from "@/lib/i18n/context";
import type {
  CongestionFilter,
  DateRange,
  PanelSegment,
  Timeframe,
} from "../types";

function todayKey(): string {
  return new Date().toISOString().slice(0, 10);
}

function inclusiveDays(range: DateRange): number {
  const start = new Date(`${range.from}T00:00:00Z`).getTime();
  const end = new Date(`${range.to || range.from}T00:00:00Z`).getTime();
  return Math.max(1, Math.round((end - start) / 86_400_000) + 1);
}

function timeframeForDateRange(range: DateRange | null): Timeframe {
  if (!range?.from) return "day";
  const days = inclusiveDays(range);
  if (days <= 1) return "day";
  if (days <= 7) return "week";
  return "month";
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

export interface RasedPageInitialState {
  /** Pre-select a port (QA harness / deep links). */
  portCd?: string | null;
  timeframe?: Timeframe;
  selectedDate?: string;
  theme?: "dark" | "light";
}

export function RasedPageContent({ initial }: { initial?: RasedPageInitialState } = {}) {
  const { ports, snapshots } = useRealData();
  const { lang } = useI18n();
  const currentUser = useMemo(() => getRasedAuthUser(), []);
  const didScopedAutoSelect = useRef(false);

  const [mounted, setMounted] = useState(false);
  const [selectedPortCd, setSelectedPortCd] = useState<string | null>(initial?.portCd ?? null);
  const [timeframe, setTimeframe] = useState<Timeframe>(initial?.timeframe ?? "day");
  const [dateRange, setDateRange] = useState<DateRange | null>(null);
  const [selectedDate, setSelectedDate] = useState<string>(initial?.selectedDate ?? todayKey);
  const [congestionFilter, setCongestionFilter] = useState<CongestionFilter>("all");
  const [panelSegment, setPanelSegment] = useState<PanelSegment>(initial?.portCd ? "car_in" : "general");
  const [passengerDirection, setPassengerDirection] = useState<1 | 2>(1);
  const [cargoDirection, setCargoDirection] = useState<3 | 4>(3);
  const [resetToken, setResetToken] = useState(0);
  const [shellTheme, setShellTheme] = useState<"dark" | "light">(initial?.theme ?? "dark");
  const [uiDensity, setUiDensity] = useState<RasedUiDensity>("standard");

  // Drives ONLY the secondary chart (week/month). Kept separate from the global
  // `timeframe` so clicking a point on the main chart never changes the period.
  const [selectedDrilldownDate, setSelectedDrilldownDate] = useState<string>(initial?.selectedDate ?? todayKey);
  const [rightColumnCollapsed, setRightColumnCollapsed] = useState(false);
  const [, startFilterTransition] = useTransition();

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

  const selectedPort = useMemo(
    () => (selectedPortCd ? ports.find((p) => p.portCd === selectedPortCd) : null),
    [selectedPortCd, ports]
  );

  const scopedPortCd = useMemo(() => {
    if (!currentUser || currentUser.role === "admin" || currentUser.scope === "all") return null;
    const allowed = currentUser.allowed_port_cds ?? (currentUser.port_cd != null ? [currentUser.port_cd] : []);
    return allowed.length === 1 ? String(allowed[0]) : null;
  }, [currentUser]);

  const handleTimeframeChange = useCallback((next: Timeframe) => {
    // Manual period selection starts from today's clean window; custom ranges
    // auto-select the period in handleDateRangeChange.
    startFilterTransition(() => {
      setDateRange(null);
      const today = todayKey();
      setSelectedDate(today);
      setSelectedDrilldownDate(today);
      setTimeframe(next);
    });
  }, [startFilterTransition]);

  const handleDateRangeChange = useCallback((range: DateRange | null) => {
    startFilterTransition(() => {
      setDateRange(range);
      // Default focus day inside the new window: today when the range covers
      // it, otherwise the first day of the range (spec: week/month drilldown
      // starts on today if within range, else the first relevant day).
      const today = todayKey();
      const rangeEnd = range?.to || range?.from || today;
      const nextDate = range?.from
        ? (today >= range.from && today <= rangeEnd ? today : range.from)
        : today;
      setSelectedDate(nextDate);
      setSelectedDrilldownDate(nextDate);
      setTimeframe(timeframeForDateRange(range));
    });
  }, [startFilterTransition]);

  const handleSelect = useCallback((cd: string | null) => {
    setSelectedPortCd(cd);
    if (cd) {
      const today = todayKey();
      const rangeEnd = dateRange?.to || dateRange?.from || today;
      const activeDate = dateRange?.from
        ? (today >= dateRange.from && today <= rangeEnd ? today : dateRange.from)
        : today;
      setSelectedDate(activeDate);
      setSelectedDrilldownDate(activeDate);
      setPanelSegment(passengerSegment(passengerDirection));
    }
  }, [dateRange?.from, dateRange?.to, passengerDirection]);

  useEffect(() => {
    if (!scopedPortCd || selectedPortCd || didScopedAutoSelect.current) return;
    if (!ports.some((port) => port.portCd === scopedPortCd)) return;
    didScopedAutoSelect.current = true;
    handleSelect(scopedPortCd);
  }, [handleSelect, ports, scopedPortCd, selectedPortCd]);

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
  }, [handleSelect, ports, selectedPortCd]);

  const handlePassengerDirectionChange = useCallback((direction: 1 | 2) => {
    startFilterTransition(() => {
      setPassengerDirection(direction);
      setPanelSegment(passengerSegment(direction));
    });
  }, [startFilterTransition]);

  const handleCargoDirectionChange = useCallback((direction: 3 | 4) => {
    startFilterTransition(() => {
      setCargoDirection(direction);
      setPanelSegment(cargoSegment(direction));
    });
  }, [startFilterTransition]);

  const handleBackToMap = useCallback(() => {
    setSelectedPortCd(null);
    setCongestionFilter("all");
    setDateRange(null);
    setSelectedDate(todayKey());
    setSelectedDrilldownDate(todayKey());
    setPanelSegment("general");
    setResetToken((n) => n + 1);
  }, []);

  // Reset dashboard-only view state when the port is cleared.
  useEffect(() => {
    if (selectedPortCd) return;
    setRightColumnCollapsed(false);
    setSelectedDrilldownDate(todayKey());
  }, [selectedPortCd]);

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
      <RasedHeader onBackToMap={selectedPort ? handleBackToMap : undefined} />
      <NationwideKpiBar
        snapshots={snapshots}
        timeframe={timeframe}
        onTimeframe={handleTimeframeChange}
        congestionFilter={congestionFilter}
        onCongestion={(next) => startFilterTransition(() => setCongestionFilter(next))}
        dateRange={dateRange}
        onDateRange={handleDateRangeChange}
        selectedPortCd={selectedPortCd}
        selectedPort={selectedPort}
        panelSegment={panelSegment}
        onPanelSegmentChange={(next) => startFilterTransition(() => setPanelSegment(next))}
        passengerDirection={passengerDirection}
        onPassengerDirectionChange={handlePassengerDirectionChange}
        cargoDirection={cargoDirection}
        onCargoDirectionChange={handleCargoDirectionChange}
      />

      <main className={`rased-main ${selectedPort ? "has-dashboard" : ""}`}>
        <RasedMap
          ports={ports}
          snapshots={snapshots}
          selectedPortCd={selectedPortCd}
          onPortSelect={handleSelect}
          congestionFilter={congestionFilter}
          resetToken={resetToken}
          onThemeChange={setShellTheme}
        />

        {selectedPort && (
          <RasedDashboard
            key={selectedPort.portCd}
            port={selectedPort}
            ports={ports}
            snapshots={snapshots}
            timeframe={timeframe}
            selectedDate={selectedDate}
            segment={panelSegment}
            passengerDirection={passengerDirection}
            cargoDirection={cargoDirection}
            dateRange={dateRange}
            congestionFilter={congestionFilter}
            shellTheme={shellTheme}
            lang={lang}
            selectedDrilldownDate={selectedDrilldownDate}
            onDrilldownDateChange={setSelectedDrilldownDate}
            rightColumnCollapsed={rightColumnCollapsed}
            onToggleRightColumn={() => setRightColumnCollapsed((v) => !v)}
          />
        )}

        <TimeframeStrip />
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
