import type { EventInfo } from "@/lib/api/rased-api";
import type { ForecastSeriesPoint } from "../types";

/**
 * Peak + event-relevance helpers for the forecast chart.
 *
 * The chart should answer "where are the upcoming peaks, and which events
 * actually explain them?" — not draw every event as a dot. These helpers detect
 * peak windows from the forecast values and attach at most one relevant event to
 * the top peaks (capped), so the chart stays readable.
 */

export interface PeakWindow {
  /** First/last index of the contiguous high run (adjacent highs merged). */
  startIndex: number;
  endIndex: number;
  /** Index of the highest point inside the window. */
  peakIndex: number;
  /** Value at the peak. */
  value: number;
}

/**
 * Detect peak windows: contiguous runs at/above `minRatio` of the series max are
 * merged into a single window (so 9:00–11:00 all-high counts as ONE peak), then
 * ranked by peak value (highest first).
 */
export function detectPeakWindows(
  values: Array<number | null>,
  minRatio = 0.6,
): PeakWindow[] {
  const nums = values.map((v) => (v == null ? 0 : v));
  const max = Math.max(0, ...nums);
  if (max <= 0) return [];
  const threshold = max * minRatio;
  const windows: PeakWindow[] = [];
  let i = 0;
  while (i < nums.length) {
    if (values[i] != null && nums[i] >= threshold) {
      let j = i;
      let peakIndex = i;
      while (j + 1 < nums.length && values[j + 1] != null && nums[j + 1] >= threshold) {
        j += 1;
        if (nums[j] > nums[peakIndex]) peakIndex = j;
      }
      windows.push({ startIndex: i, endIndex: j, peakIndex, value: nums[peakIndex] });
      i = j + 1;
    } else {
      i += 1;
    }
  }
  return windows.sort((a, b) => b.value - a.value);
}

export interface PeakEventAnnotation {
  /** Index on the series where the annotation sits (peak day, or the day before). */
  index: number;
  date: string;
  /** At most one event per peak. */
  event: EventInfo;
  /** Value at the peak (for placing/styling the annotation). */
  peakValue: number;
}

/**
 * Pick the event annotations to show on the chart: for the top `maxN` peak
 * windows, attach ONE relevant event each. An event is relevant if it falls on
 * the peak day, or (more conservatively) the day before it. Peaks without a
 * relevant event are skipped — never invent a relationship.
 *
 * Returns at most `maxN` annotations, de-duplicated by index.
 */
export function selectPeakEventAnnotations(
  series: ForecastSeriesPoint[],
  values: Array<number | null>,
  eventsByDate: Map<string, EventInfo[]> | undefined,
  maxN = 3,
): PeakEventAnnotation[] {
  if (!eventsByDate || eventsByDate.size === 0) return [];
  const windows = detectPeakWindows(values);
  const out: PeakEventAnnotation[] = [];
  const usedIndex = new Set<number>();

  for (const w of windows) {
    if (out.length >= maxN) break;
    const peak = series[w.peakIndex];
    if (!peak) continue;

    // Same day as the peak = relevant.
    let idx = w.peakIndex;
    let events = eventsByDate.get(peak.date) ?? [];
    // Otherwise the day before the peak = possibly relevant.
    if (events.length === 0 && w.peakIndex > 0) {
      const prev = series[w.peakIndex - 1];
      const prevEvents = prev ? eventsByDate.get(prev.date) ?? [] : [];
      if (prevEvents.length > 0) {
        idx = w.peakIndex - 1;
        events = prevEvents;
      }
    }
    if (events.length === 0 || usedIndex.has(idx)) continue;

    usedIndex.add(idx);
    out.push({ index: idx, date: series[idx].date, event: events[0], peakValue: w.value });
  }

  return out;
}
