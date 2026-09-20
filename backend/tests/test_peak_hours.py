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


def test_zero_traffic_hours_are_included_and_missing_hours_break_runs():
    factors = compute_peak_factors({0: 0, 1: 100})
    assert factors == {0: 0, 1: 2}
    peaks = compute_hour_peaks({0: 0, 1: 400, 3: 400, 5: 400, 6: 0, 7: 0})
    assert not any(p.sustained_peak for p in peaks)
    assert busiest_window({h: 0 for h in range(24)}, [(7, 15, 'day')]) is None


def test_qmo_uses_same_factors_as_dashboard_even_with_conflicting_ratios():
    import pandas as pd
    from app.services.qmo import qmo_real_config as qmo
    hourly = {h: (400 if h in (12, 13, 14) else 0 if h < 6 else 100) for h in range(24)}
    data = pd.DataFrame([{'port': 'Test', 'date': '2026-09-01', 'hour': h, 'volume': v, 'RATIO': 1/24, 'is_weekend': False, 'port_type': 'Passenger', 'direction': 'Arrival', 'Type/Track': 'Common'} for h, v in hourly.items()])
    qmo._build_peak_factors(data)
    actual = qmo.PEAK_FACTORS['Test']['weekday']['_stream_dates'][('Passenger', 'Arrival', 'Common')]['2026-09-01']
    assert actual == {str(h): v for h, v in compute_peak_factors(hourly).items()}


def test_typical_hourly_profile_does_not_multiply_volume_by_number_of_days(monkeypatch):
    import pandas as pd
    from app.services import data_store
    rows = [{'PORT_CD':35, 'GROUP':3, 'DATE_STR':day, 'HOUR':h, 'PREDICT_HOUR':100 if h == 0 else 200} for day in ('2026-09-01','2026-09-02') for h in (0,1)]
    monkeypatch.setattr(data_store, '_df', pd.DataFrame(rows))
    assert data_store.get_hourly_totals_all_dates(35, [3], average=True) == {0:100, 1:200}



def test_threshold_preserves_qmo_rounding_before_peak_classification():
    hourly = {h: (129.6 if h in (12, 13, 14) else (2400 - 3 * 129.6) / 21) for h in range(24)}
    peaks = {p.hour:p for p in compute_hour_peaks(hourly)}
    assert peaks[12].peak_factor == 1.3
    assert all(peaks[h].sustained_peak for h in (12, 13, 14))



def test_shared_peak_threshold_honors_same_config_override_as_qmo(tmp_path, monkeypatch):
    import json
    from app.services.peak_hours import configured_peak_options
    path = tmp_path / 'config.json'
    path.write_text(json.dumps({'sustained_peak': {'peak_factor_threshold': 1.7, 'min_consecutive_hours': 3}}))
    monkeypatch.setenv('QMO_CONFIG_PATH', str(path))
    assert configured_peak_options() == {'threshold': 1.7, 'min_consecutive_hours': 3}
