"""Canonical hourly peak definition for forecast, QMO and roster.

Factor = forecast volume / mean of observed hourly volumes, including zeros.
Factors are rounded to two decimals before threshold comparison, preserving
QMO’s existing boundary rule. Missing hours break consecutive peak runs.
Sustained means more than the configured minimum (default 2: three hours).
"""
from __future__ import annotations

from dataclasses import dataclass
import json
import os
from pathlib import Path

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
    """hour -> factor relative to observed hours, including zero traffic."""
    observed = list(hourly_values.values())
    if not observed:
        return {hour: 0.0 for hour in hourly_values}
    avg = sum(observed) / len(observed)
    if avg <= 0:
        return {hour: 0.0 for hour in hourly_values}
    return {hour: round(value / avg, 2) if value else 0.0 for hour, value in hourly_values.items()}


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
        if streak and hour != streak[-1] + 1:
            flush_streak()
            streak.clear()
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
    if not hourly_values or not any(value > 0 for value in hourly_values.values()):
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


def configured_peak_options() -> dict:
    """Read the same QMO configuration used by its sustained-peak calculation."""
    config_path = Path(os.getenv("QMO_CONFIG_PATH", str(Path(__file__).parent / "qmo/config/config.json")))
    config = json.loads(config_path.read_text())
    settings = config.get("sustained_peak", {})
    return {"threshold": settings.get("peak_factor_threshold", DEFAULT_PEAK_FACTOR_THRESHOLD),
            "min_consecutive_hours": settings.get("min_consecutive_hours", DEFAULT_MIN_CONSECUTIVE_HOURS)}
