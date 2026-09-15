"""Shared "is this hour a peak hour" definition, used consistently by the
QMO engine, the auto-generated shift roster, and the Rased dashboard's
upcoming-peaks widget.

QMO's engine (qmo_real_config.py) computes peak_factor as RATIO * 24, where
RATIO is each hour's share of that day's total volume. That is mathematically
identical to `hour_value / day_average` (since day_average = day_total / 24),
so this module works directly off a list of hourly values -- it doesn't need
a RATIO column, and applies the same definition whether the values come from
QMO's `volume_predictions` table or the main dashboard's live forecast data.

Definition (matches QMO's existing `enrich_sustained_peak`):
  - peak_factor(hour) = hour_value / mean(nonzero hourly values that day)
  - an hour is "instantaneously" peak if peak_factor >= threshold (default 1.3)
  - an hour is "sustained peak" only if it's part of a run of MORE THAN
    min_consecutive_hours (default 2, i.e. 3+ hours) of instantaneous peaks
"""
from __future__ import annotations

from dataclasses import dataclass

DEFAULT_PEAK_FACTOR_THRESHOLD = 1.3
DEFAULT_MIN_CONSECUTIVE_HOURS = 2


@dataclass
class HourPeakInfo:
    hour: int
    value: float
    peak_factor: float
    is_peak_hour: bool
    sustained_peak: bool


def compute_peak_factors(hourly_values: dict[int, float]) -> dict[int, float]:
    """hour -> peak_factor (value / mean of nonzero hourly values)."""
    nonzero = [v for v in hourly_values.values() if v and v > 0]
    if not nonzero:
        return {hour: 0.0 for hour in hourly_values}
    avg = sum(nonzero) / len(nonzero)
    if avg <= 0:
        return {hour: 0.0 for hour in hourly_values}
    return {hour: (value / avg if value else 0.0) for hour, value in hourly_values.items()}


def compute_hour_peaks(
    hourly_values: dict[int, float],
    *,
    threshold: float = DEFAULT_PEAK_FACTOR_THRESHOLD,
    min_consecutive_hours: int = DEFAULT_MIN_CONSECUTIVE_HOURS,
) -> list[HourPeakInfo]:
    """Full per-hour breakdown, sorted by hour: peak_factor, instantaneous
    peak flag, and sustained-peak flag (part of a 3+ hour consecutive run)."""
    peak_factors = compute_peak_factors(hourly_values)
    hours = sorted(hourly_values.keys())
    instantaneous = {hour: peak_factors[hour] >= threshold for hour in hours}

    sustained: dict[int, bool] = {hour: False for hour in hours}
    streak: list[int] = []

    def flush_streak() -> None:
        if len(streak) > min_consecutive_hours:
            for h in streak:
                sustained[h] = True

    for hour in hours:
        if instantaneous[hour]:
            streak.append(hour)
        else:
            flush_streak()
            streak.clear()
    flush_streak()

    return [
        HourPeakInfo(
            hour=hour,
            value=hourly_values[hour],
            peak_factor=peak_factors[hour],
            is_peak_hour=instantaneous[hour],
            sustained_peak=sustained[hour],
        )
        for hour in hours
    ]


def busiest_window(
    hourly_values: dict[int, float],
    windows: list[tuple[int, int, str]],
    *,
    threshold: float = DEFAULT_PEAK_FACTOR_THRESHOLD,
    min_consecutive_hours: int = DEFAULT_MIN_CONSECUTIVE_HOURS,
) -> str | None:
    """Given hour windows like QMO's shifts [(7,15,"Shift 1"), (15,23,"Shift 2"),
    (23,7,"Shift 3")], return the window name with the most sustained-peak
    hours (ties broken by mean peak_factor). Returns None if there's no data."""
    if not hourly_values:
        return None
    peaks = compute_hour_peaks(hourly_values, threshold=threshold, min_consecutive_hours=min_consecutive_hours)
    by_hour = {p.hour: p for p in peaks}

    def hours_in_window(start: int, end: int) -> list[int]:
        if start < end:
            return list(range(start, end))
        return list(range(start, 24)) + list(range(0, end))

    best_name: str | None = None
    best_score: tuple[int, float] | None = None
    for start, end, name in windows:
        window_hours = [h for h in hours_in_window(start, end) if h in by_hour]
        if not window_hours:
            continue
        sustained_count = sum(1 for h in window_hours if by_hour[h].sustained_peak)
        avg_factor = sum(by_hour[h].peak_factor for h in window_hours) / len(window_hours)
        score = (sustained_count, avg_factor)
        if best_score is None or score > best_score:
            best_score = score
            best_name = name
    return best_name
