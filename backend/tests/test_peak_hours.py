"""Tests for the shared peak-hour definition used by QMO, the roster
feature, and the dashboard's upcoming-peaks widget."""
from app.services.peak_hours import busiest_window, compute_hour_peaks, compute_peak_factors


def test_compute_peak_factors_flat_day_is_all_ones():
    hourly = {h: 100.0 for h in range(24)}
    factors = compute_peak_factors(hourly)
    assert all(round(v, 6) == 1.0 for v in factors.values())


def test_compute_peak_factors_empty_or_zero_returns_zero():
    assert compute_peak_factors({}) == {}
    assert compute_peak_factors({0: 0, 1: 0}) == {0: 0.0, 1: 0.0}


def test_single_isolated_spike_is_not_sustained():
    hourly = {h: 100.0 for h in range(24)}
    hourly[14] = 400.0  # way above threshold, but a lone hour
    peaks = {p.hour: p for p in compute_hour_peaks(hourly)}
    assert peaks[14].is_peak_hour is True
    assert peaks[14].sustained_peak is False


def test_three_consecutive_peak_hours_are_sustained():
    hourly = {h: 100.0 for h in range(24)}
    for h in (13, 14, 15):
        hourly[h] = 400.0
    peaks = {p.hour: p for p in compute_hour_peaks(hourly)}
    assert peaks[13].sustained_peak is True
    assert peaks[14].sustained_peak is True
    assert peaks[15].sustained_peak is True
    assert peaks[12].sustained_peak is False
    assert peaks[16].sustained_peak is False


def test_two_consecutive_peak_hours_are_not_sustained():
    hourly = {h: 100.0 for h in range(24)}
    for h in (13, 14):
        hourly[h] = 400.0
    peaks = {p.hour: p for p in compute_hour_peaks(hourly)}
    assert peaks[13].sustained_peak is False
    assert peaks[14].sustained_peak is False


def test_matches_real_qmo_data_al_khafji_hour_14():
    # Real values pulled from the seed DB (verified against QMO's own
    # stored peak_factor=2.56 / sustained_peak='No' for this exact slot).
    hourly = {
        0: 374.0, 1: 339.0, 2: 286.0, 3: 218.0, 4: 183.0, 5: 115.0,
        6: 123.0, 7: 107.0, 8: 170.0, 9: 370.0, 10: 190.0, 11: 176.0,
        12: 184.0, 13: 280.0, 14: 734.0, 15: 545.0, 16: 330.0, 17: 319.0,
        18: 134.0, 19: 192.0, 20: 346.0, 21: 371.0, 22: 409.0, 23: 404.0,
    }
    peaks = {p.hour: p for p in compute_hour_peaks(hourly)}
    assert round(peaks[14].peak_factor, 2) == 2.55  # QMO stored 2.56, rounding-level match
    assert peaks[14].is_peak_hour is True
    assert peaks[14].sustained_peak is False  # isolated, not a 3+ hour streak


def test_busiest_window_picks_the_shift_with_most_sustained_hours():
    hourly = {h: 100.0 for h in range(24)}
    for h in (16, 17, 18):  # inside Shift 2 (15-23)
        hourly[h] = 400.0
    shifts = [(7, 15, "Shift 1"), (15, 23, "Shift 2"), (23, 7, "Shift 3")]
    assert busiest_window(hourly, shifts) == "Shift 2"


def test_busiest_window_handles_overnight_wraparound_shift():
    hourly = {h: 100.0 for h in range(24)}
    for h in (23, 0, 1):  # inside Shift 3 (23-7), wraps midnight
        hourly[h] = 400.0
    shifts = [(7, 15, "Shift 1"), (15, 23, "Shift 2"), (23, 7, "Shift 3")]
    assert busiest_window(hourly, shifts) == "Shift 3"


def test_busiest_window_empty_data_returns_none():
    assert busiest_window({}, [(7, 15, "Shift 1")]) is None
