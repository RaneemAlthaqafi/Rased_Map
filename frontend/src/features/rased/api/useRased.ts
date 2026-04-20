/**
 * React Query-free hooks for Rased simulation. We don't need server caching
 * here — everything is pure/deterministic — but we do want hourly refreshes
 * for the "live" snapshot so the map feels alive.
 */
"use client";

import { useEffect, useMemo, useState } from "react";
import { PORT_SEEDS } from "../data/ports";
import {
  buildOperationalState,
  snapshotsAll,
} from "../sim/simulator";
import type {
  PortOperationalState,
  PortTrafficSnapshot,
  Timeframe,
} from "../types";

/** Recompute every hour (±). Cheap because the sim is deterministic. */
const HOURLY_MS = 60 * 60 * 1000;

export function useAllPortSnapshots(): {
  snapshots: PortTrafficSnapshot[];
  lastTick: number;
} {
  const [tick, setTick] = useState(() => Date.now());

  useEffect(() => {
    // Align the next tick to the top of the next hour, then fire hourly.
    // We keep the timeout + interval IDs in plain closure vars so we don't
    // depend on smuggling properties onto the setTimeout return value (which
    // is a primitive number in browsers and breaks at runtime).
    let timeoutId: ReturnType<typeof setTimeout> | null = null;
    let intervalId: ReturnType<typeof setInterval> | null = null;

    const now = new Date();
    const msToNextHour =
      (60 - now.getMinutes()) * 60 * 1000 - now.getSeconds() * 1000;

    timeoutId = setTimeout(() => {
      setTick(Date.now());
      intervalId = setInterval(() => setTick(Date.now()), HOURLY_MS);
    }, Math.max(1000, msToNextHour));

    return () => {
      if (timeoutId !== null) clearTimeout(timeoutId);
      if (intervalId !== null) clearInterval(intervalId);
    };
  }, []);

  const snapshots = useMemo(() => snapshotsAll(), [tick]);
  return { snapshots, lastTick: tick };
}

export function usePortOperationalState(
  portCd: string | null,
  timeframe: Timeframe,
  selectedDate: string
): PortOperationalState | null {
  const { lastTick } = useAllPortSnapshots();
  return useMemo(() => {
    if (!portCd) return null;
    return buildOperationalState(portCd, timeframe, selectedDate);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [portCd, timeframe, selectedDate, lastTick]);
}

export function usePorts() {
  return PORT_SEEDS;
}
