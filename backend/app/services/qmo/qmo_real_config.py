#!/usr/bin/env python
# coding: utf-8
"""
QMO Lane & Manpower Optimizer - Real Config Version
===================================================
Based on QMO_improved.py with:
  - Percentage-based cargo relabeling instead of round-robin (configurable)
  - Peak-aware lane calculation using per-shift/hour peak factors from config
  - Correct lane formula: ceil(volume / ((max_wait × 60 / process_time) + 1))
  - Employee constraint: lanes reduced when staff is insufficient
  - No-wait / waiting vehicle metrics
  - Fixed round-robin fallback (uses working counts, not stale originals)
"""

import argparse
import json
import logging
import pathlib
import sys

import numpy as np
import pandas as pd

# ---------------------------------------------------------------------------
# Module-level placeholders — all populated from config.json at startup.
# ---------------------------------------------------------------------------
PORT_CODE_MAP         = {}
PORT_NAME_TO_CODE     = {}   # reverse: port name → numeric code
GROUP_TYPE_MAP        = {}
GROUP_DIR_MAP         = {}
EXCEPTION_PORTS       = set()
EXCLUDED_STAGES       = set()
SHIFTS                = []
WEEKEND_DAYS          = None
STATUS_WARNING        = None
STATUS_CRITICAL       = None
OUTLIER_QUANTILE      = None
CARGO_COMMON_ORDER    = None
CARGO_REG_TRANS_ORDER = None
CARGO_RELABEL_METHOD  = None
PROPORTIONS           = {}
PEAK_FACTORS          = {}   # {port_name: {shift: {str(hour): factor}}} — computed from RATIO
CONGESTION_CFG        = {}   # {peak_factor_threshold, congested_lanes_per_emp}
SUSTAINED_PEAK_CFG    = {}   # {min_consecutive_hours, peak_factor_threshold}

# Column name aliases
PORT_COL         = "Port Name"
LANE_TYPE_COL    = "Lane Type (Trucks / Passenger Vehicles)"
DIRECTION_COL    = "Journey Direction"
STAGE_COL        = "Stage in correct order"
PCT_COL          = "% of vehicles to complete this stage (% of total)"
LANES_PER_EMP    = "Lanes/Vehicles  handled per employee"
WAIT_TIME_COL    = "Maximum Acceptable Wait Time (Minutes)"
PROCESS_TIME_COL = "Time Spent on Process (seconds)"
LANES_COL        = "Number of Lanes"
EMP_ROLE_COL     = "Employee Roles"

# ---------------------------------------------------------------------------
# Logging
# ---------------------------------------------------------------------------
logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(message)s",
    handlers=[logging.StreamHandler(sys.stdout)],
)
log = logging.getLogger(__name__)


# ---------------------------------------------------------------------------
# Config loader
# ---------------------------------------------------------------------------
def load_config(path: str) -> None:
    global PORT_CODE_MAP, PORT_NAME_TO_CODE, GROUP_TYPE_MAP, GROUP_DIR_MAP
    global EXCEPTION_PORTS, EXCLUDED_STAGES, SHIFTS, WEEKEND_DAYS
    global STATUS_WARNING, STATUS_CRITICAL, OUTLIER_QUANTILE
    global CARGO_COMMON_ORDER, CARGO_REG_TRANS_ORDER, CARGO_RELABEL_METHOD
    global PROPORTIONS, PEAK_FACTORS, CONGESTION_CFG, SUSTAINED_PEAK_CFG

    cfg_path = pathlib.Path(path)
    if not cfg_path.exists():
        raise FileNotFoundError(f"Config file not found: {cfg_path.resolve()}")

    with open(cfg_path, encoding="utf-8") as f:
        cfg = json.load(f)

    PORT_CODE_MAP      = {int(k): v for k, v in cfg["port_codes"].items()}
    PORT_NAME_TO_CODE  = {v: int(k) for k, v in cfg["port_codes"].items()}
    GROUP_TYPE_MAP = {int(k): v["type"]      for k, v in cfg["group_mappings"].items()}
    GROUP_DIR_MAP  = {int(k): v["direction"] for k, v in cfg["group_mappings"].items()}

    EXCEPTION_PORTS = set(cfg["exception_ports"])
    EXCLUDED_STAGES = set(cfg["excluded_stages"])
    SHIFTS          = [tuple(s) for s in cfg["shifts"]]
    WEEKEND_DAYS    = cfg["weekend_days"]

    STATUS_WARNING   = cfg["status_thresholds"]["warning"]
    STATUS_CRITICAL  = cfg["status_thresholds"]["critical"]
    OUTLIER_QUANTILE = cfg["outlier_trim_quantile"]

    CARGO_COMMON_ORDER    = cfg["cargo_track_relabel_order"]["common"]
    CARGO_REG_TRANS_ORDER = cfg["cargo_track_relabel_order"]["regular_transit"]
    CARGO_RELABEL_METHOD  = cfg.get("cargo_track_relabel_method", "round_robin")
    PROPORTIONS           = cfg.get("proportions", {})
    CONGESTION_CFG        = cfg.get("congestion", {})
    SUSTAINED_PEAK_CFG    = cfg.get("sustained_peak", {
        "min_consecutive_hours": 2,
        "peak_factor_threshold": 1.3,
    })

    log.info("Config loaded from: %s", cfg_path.resolve())
    log.info("  Ports              : %s", list(PORT_CODE_MAP.values()))
    log.info("  Exception ports    : %s", sorted(EXCEPTION_PORTS))
    log.info("  Excluded stages    : %s", sorted(EXCLUDED_STAGES))
    log.info("  Shifts             : %s", [(s[2], f"{s[0]}–{s[1]}h") for s in SHIFTS])
    log.info("  Status thresholds  : warning=%s%%  critical=%s%%", STATUS_WARNING, STATUS_CRITICAL)
    log.info("  Cargo relabel method: %s", CARGO_RELABEL_METHOD)
    log.info("  Peak factors       : computed from RATIO column in volume file")
    log.info("  Congestion cfg     : %s", CONGESTION_CFG)
    log.info("  Sustained peak cfg : %s", SUSTAINED_PEAK_CFG)


# ---------------------------------------------------------------------------
# CLI
# ---------------------------------------------------------------------------
def parse_args() -> argparse.Namespace:
    default_config = str(pathlib.Path(__file__).parent / "config.json")

    p = argparse.ArgumentParser(
        description="QMO Lane and Manpower Optimizer - Real Config Version",
        formatter_class=argparse.ArgumentDefaultsHelpFormatter,
    )
    p.add_argument("port_file",                  help="Port configuration CSV")
    p.add_argument("employee_file",              help="Employee staffing CSV")
    p.add_argument("volume_file",                help="Volume predictions CSV")
    p.add_argument("lanes_output",               help="Output: lane/manpower schedule CSV")
    p.add_argument("vehicle_level_output",       help="Output: per-vehicle time metrics CSV")
    p.add_argument("vehicle_stage_level_output", help="Output: per-vehicle per-stage allocation CSV")
    p.add_argument("daily_total_time_output",    help="Output: daily aggregated time metrics CSV")
    p.add_argument("--shift-summary-output",     default=None,
                   help="Optional output: shift-level summary CSV")
    p.add_argument("--config", default=default_config, help="Path to config.json")
    p.add_argument("--log-level", default="INFO",
                   choices=["DEBUG", "INFO", "WARNING", "ERROR"],
                   help="Logging verbosity")
    return p.parse_args()


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------
def get_shift(hour: int) -> str:
    for start, end, name in SHIFTS:
        if start <= end:
            # normal shift — inclusive on both ends; first matching shift wins
            if start <= hour <= end:
                return name
        else:
            # overnight shift wraps midnight (e.g. 23–7) — inclusive on both ends
            if hour >= start or hour <= end:
                return name
    return "Unknown"


def _validate_columns(df: pd.DataFrame, required: list, file_desc: str) -> None:
    missing = [c for c in required if c not in df.columns]
    if missing:
        raise ValueError(f"{file_desc} missing required columns: {missing}")


def _round_robin_tags(tag_order: list, tag_counts: dict, target_len: int) -> list:
    """
    Fill a list of length `target_len` by cycling through tag_order,
    consuming each tag only as many times as tag_counts allows.
    """
    counts = dict(tag_counts)
    result = []

    while len(result) < target_len:
        progress = False
        for tag in tag_order:
            if counts.get(tag, 0) > 0:
                result.append(tag)
                counts[tag] -= 1
                progress = True
            if len(result) == target_len:
                break

        if not progress:
            # Use working counts (not stale originals) to pick fallback
            fallback = tag_order[0] if all(v == 0 for v in counts.values()) else \
                       max(tag_order, key=lambda t: counts.get(t, 0))
            result.append(fallback)

    return result


def _proportional_tags(tag_order: list, proportions: dict, target_len: int) -> list:
    """
    Fill a list of length `target_len` by assigning tags based on fixed proportions.
    Remaining slots after int truncation fall back to the first (highest-priority) tag.
    """
    result = []
    for tag in tag_order:
        count = int(proportions.get(tag, 0) * target_len)
        result.extend([tag] * count)

    while len(result) < target_len:
        result.append(tag_order[0])

    return result[:target_len]


def _allocate_tags(method: str, tag_order: list, tag_counts: dict,
                   proportions: dict, target_len: int) -> list:
    if method == "percentage":
        return _proportional_tags(tag_order, proportions, target_len)
    return _round_robin_tags(tag_order, tag_counts, target_len)


def _add_port_code(df: pd.DataFrame) -> pd.DataFrame:
    """Insert 'Port Code' column immediately after 'Port Name'."""
    if PORT_COL not in df.columns:
        return df
    df = df.copy()
    idx = df.columns.get_loc(PORT_COL) + 1
    df.insert(idx, "Port Code", df[PORT_COL].map(PORT_NAME_TO_CODE))
    return df


def _validate_lanes_rows(lanes_df: pd.DataFrame, port_df: pd.DataFrame) -> pd.DataFrame:
    """
    Drop any lanes row whose (port, lane_type, direction, type/track, stage)
    combination is not present in the port config.  Logs a warning for each
    dropped combination so mismatches are visible.
    """
    valid = set(
        zip(
            port_df[PORT_COL], port_df[LANE_TYPE_COL], port_df[DIRECTION_COL],
            port_df["Type/Track"], port_df[STAGE_COL],
        )
    )
    mask = lanes_df.apply(
        lambda r: (
            r[PORT_COL], r[LANE_TYPE_COL], r[DIRECTION_COL],
            r["Type/Track"], r[STAGE_COL],
        ) in valid,
        axis=1,
    )
    invalid = lanes_df[~mask]
    if not invalid.empty:
        bad_combos = (
            invalid[[PORT_COL, LANE_TYPE_COL, DIRECTION_COL, "Type/Track", STAGE_COL]]
            .drop_duplicates()
        )
        log.warning(
            "Dropping %d lanes rows (%d unique combos) not found in port config:",
            len(invalid), len(bad_combos),
        )
        for _, r in bad_combos.iterrows():
            log.warning(
                "  %s | %s | %s | %s | %s",
                r[PORT_COL], r[LANE_TYPE_COL], r[DIRECTION_COL],
                r["Type/Track"], r[STAGE_COL],
            )
    return lanes_df[mask].copy()


# ---------------------------------------------------------------------------
# Phase 1 — Load inputs
# ---------------------------------------------------------------------------
def _build_peak_factors(df: pd.DataFrame) -> None:
    global PEAK_FACTORS
    result = {}

    # Prefer the upstream hourly distribution signal when available.
    # A normal hour has RATIO ~= 1/24, so RATIO * 24 gives a factor around 1.0.
    ratio_series = pd.to_numeric(df.get("RATIO"), errors="coerce") if "RATIO" in df.columns else None
    use_ratio = ratio_series is not None and ratio_series.notna().any()

    for day_type, grp in df.groupby("is_weekend"):
        key = "weekend" if day_type else "weekday"

        if use_ratio:
            grp = grp.copy()
            grp["ratio_factor"] = pd.to_numeric(grp["RATIO"], errors="coerce") * 24
            date_ratio = (
                grp.dropna(subset=["ratio_factor"])
                .groupby(["port", "date", "hour"])["ratio_factor"]
                .mean()
                .round(2)
            )
            stream_date_ratio = (
                grp.dropna(subset=["ratio_factor"])
                .groupby(["port", "port_type", "direction", "Type/Track", "date", "hour"])["ratio_factor"]
                .mean()
                .round(2)
            )
            stream_ratio = (
                grp.dropna(subset=["ratio_factor"])
                .groupby(["port", "port_type", "direction", "Type/Track", "hour"])["ratio_factor"]
                .mean()
                .round(2)
            )
            ratio = (
                grp.dropna(subset=["ratio_factor"])
                .groupby(["port", "hour"])["ratio_factor"]
                .mean()
                .round(2)
            )
        else:
            # Fallback: compute the hourly shape from PREDICT when RATIO is absent.
            daily_avg = grp.groupby(["port", "date"])["volume"].mean()
            hourly_avg = grp.groupby(["port", "date", "hour"])["volume"].mean()
            date_ratio = (hourly_avg / daily_avg).round(2)
            ratio = (hourly_avg / daily_avg).groupby(["port", "hour"]).mean().round(2)
            stream_daily_avg = grp.groupby(["port", "port_type", "direction", "Type/Track", "date"])["volume"].mean()
            stream_hourly_avg = grp.groupby(["port", "port_type", "direction", "Type/Track", "date", "hour"])["volume"].mean()
            stream_date_ratio = (stream_hourly_avg / stream_daily_avg).round(2)
            stream_ratio = (
                (stream_hourly_avg / stream_daily_avg)
                .groupby(["port", "port_type", "direction", "Type/Track", "hour"])
                .mean()
                .round(2)
            )

        for (port, hour), factor in ratio.items():
            result.setdefault(port, {}).setdefault(key, {})[str(hour)] = factor
        for (port, date, hour), factor in date_ratio.items():
            day_factors = result.setdefault(port, {}).setdefault(key, {})
            day_factors.setdefault("_dates", {}).setdefault(str(date), {})[str(hour)] = factor
        for (port, port_type, direction, track, hour), factor in stream_ratio.items():
            day_factors = result.setdefault(port, {}).setdefault(key, {})
            stream_key = (port_type, direction, track)
            day_factors.setdefault("_streams", {}).setdefault(stream_key, {})[str(hour)] = factor
        for (port, port_type, direction, track, date, hour), factor in stream_date_ratio.items():
            day_factors = result.setdefault(port, {}).setdefault(key, {})
            stream_key = (port_type, direction, track)
            day_factors.setdefault("_stream_dates", {}).setdefault(stream_key, {}).setdefault(str(date), {})[str(hour)] = factor

    PEAK_FACTORS = result
    source = "RATIO × 24" if use_ratio else "PREDICT hourly shape"
    log.info("  Peak factors computed from %s for %d ports (weekday + weekend)", source, len(result))


def _lookup_peak_factor(
    port_name: str,
    lane_type: str,
    direction: str,
    track_type: str,
    date,
    is_weekend: bool,
    hour: int,
) -> float:
    day_type = "weekend" if is_weekend else "weekday"
    day_factors = PEAK_FACTORS.get(port_name, {}).get(day_type, {})
    hour_key = str(hour)
    date_key = str(date)
    streams = day_factors.get("_streams", {})
    stream_dates = day_factors.get("_stream_dates", {})

    def stream_value(track: str):
        return streams.get((lane_type, direction, track), {}).get(hour_key)

    def stream_date_value(track: str):
        return stream_dates.get((lane_type, direction, track), {}).get(date_key, {}).get(hour_key)

    if track_type == "Common":
        factor = stream_date_value("Common")
        if factor is not None:
            return factor
        values = [
            hours[hour_key]
            for (stream_lane_type, stream_direction, _), by_date in stream_dates.items()
            for stored_date, hours in by_date.items()
            if stored_date == date_key
            and stream_lane_type == lane_type
            and stream_direction == direction
            and hour_key in hours
        ]
    else:
        values = [stream_date_value(t.strip()) for t in track_type.split(",")]
        values = [v for v in values if v is not None]

    if values:
        return round(float(np.mean(values)), 2)

    date_factor = day_factors.get("_dates", {}).get(date_key, {}).get(hour_key)
    if date_factor is not None:
        return date_factor

    if track_type == "Common":
        factor = stream_value("Common")
        if factor is not None:
            return factor
        values = [
            hours[hour_key]
            for (stream_lane_type, stream_direction, _), hours in streams.items()
            if stream_lane_type == lane_type and stream_direction == direction and hour_key in hours
        ]
    else:
        values = [stream_value(t.strip()) for t in track_type.split(",")]
        values = [v for v in values if v is not None]

    if values:
        return round(float(np.mean(values)), 2)

    return day_factors.get(hour_key, 1.0)


def load_volume(path: str) -> pd.DataFrame:
    log.info("Loading volume data: %s", path)
    df = pd.read_csv(path)

    _RENAME = {
        "GGROUP": "GROUP",
        "DDATE":  "DATE",
        "HHOUR":  "HOUR",
        "MMONTH": "MONTH",
        "DDAY":   "DAY",
        "LLOWER": "LOWER",
        "UUPPER": "UPPER",
    }
    rename_map = {old: new for old, new in _RENAME.items() if old in df.columns}
    if rename_map:
        df = df.rename(columns=rename_map)
        log.info("  Renamed columns: %s", rename_map)

    _validate_columns(df, ["PORT_CD", "GROUP", "TRAN_TYPE_NAME", "PREDICT"], "volume_file")

    df["port"]      = df["PORT_CD"].map(PORT_CODE_MAP)
    unknown = df[df["port"].isna()]["PORT_CD"].unique()
    if len(unknown):
        log.warning("  Unknown PORT_CD values (skipped): %s", unknown.tolist())
    df = df.dropna(subset=["port"])

    df["port_type"]  = df["GROUP"].map(GROUP_TYPE_MAP)
    df["direction"]  = df["GROUP"].map(GROUP_DIR_MAP)
    df["Type/Track"] = df["TRAN_TYPE_NAME"]
    df["volume"]     = df["PREDICT"]
    df["date"]       = pd.to_datetime(df["DATE"], format="%d-%b-%y").dt.date
    df["hour"]       = df["HOUR"].astype(int)
    df["shift"]      = df["hour"].apply(get_shift)
    df["is_weekend"] = pd.to_datetime(df["DATE"], format="%d-%b-%y").dt.weekday.isin(WEEKEND_DAYS)

    _build_peak_factors(df)

    grouped = df.groupby(
        ["port", "port_type", "direction", "date", "shift", "hour", "Type/Track", "is_weekend"],
        as_index=False
    )["volume"].sum()

    log.info("  Loaded %d volume records → %d grouped rows", len(df), len(grouped))
    return grouped


def load_volume_from_df(df: pd.DataFrame) -> pd.DataFrame:
    """Same as load_volume but accepts an in-memory DataFrame (for API use)."""
    log.info("Loading volume data from DataFrame (%d rows)", len(df))

    _RENAME = {
        "GGROUP": "GROUP", "DDATE": "DATE", "HHOUR": "HOUR",
        "MMONTH": "MONTH", "DDAY": "DAY", "LLOWER": "LOWER", "UUPPER": "UPPER",
    }
    rename_map = {old: new for old, new in _RENAME.items() if old in df.columns}
    if rename_map:
        df = df.rename(columns=rename_map)

    _validate_columns(df, ["PORT_CD", "GROUP", "TRAN_TYPE_NAME", "PREDICT"], "volume_df")

    df["port"]       = df["PORT_CD"].map(PORT_CODE_MAP)
    df = df.dropna(subset=["port"])
    df["port_type"]  = df["GROUP"].map(GROUP_TYPE_MAP)
    df["direction"]  = df["GROUP"].map(GROUP_DIR_MAP)
    df["Type/Track"] = df["TRAN_TYPE_NAME"]
    df["volume"]     = df["PREDICT"]
    # DATE comes from the canonical volume table's DATE_STR (ISO
    # "YYYY-MM-DD", see data_store.load_qmo_volume_from_disk /
    # excel_parser.py), not the legacy QMO snapshot's "%d-%b-%y" -- that
    # format is only used by the raw-CSV load_volume() above.
    parsed_date      = pd.to_datetime(df["DATE"], format="%Y-%m-%d")
    df["date"]       = parsed_date.dt.date
    df["hour"]       = df["HOUR"].astype(int)
    df["shift"]      = df["hour"].apply(get_shift)
    df["is_weekend"] = parsed_date.dt.weekday.isin(WEEKEND_DAYS)

    _build_peak_factors(df)

    grouped = df.groupby(
        ["port", "port_type", "direction", "date", "shift", "hour", "Type/Track", "is_weekend"],
        as_index=False
    )["volume"].sum()

    log.info("  Processed %d volume records → %d grouped rows", len(df), len(grouped))
    return grouped


def load_ports(path: str) -> pd.DataFrame:
    log.info("Loading port config: %s", path)
    df = pd.read_csv(path)
    _validate_columns(df, [PORT_COL, LANE_TYPE_COL, DIRECTION_COL, STAGE_COL, PCT_COL,
                            LANES_PER_EMP, WAIT_TIME_COL, PROCESS_TIME_COL, LANES_COL,
                            EMP_ROLE_COL], "port_file")

    if df[PCT_COL].dtype == object:
        df[PCT_COL] = df[PCT_COL].str.rstrip('%').astype(float) / 100
    else:
        df[PCT_COL] = pd.to_numeric(df[PCT_COL], errors="coerce")
        if df[PCT_COL].max() > 1:
            df[PCT_COL] = df[PCT_COL] / 100

    log.info("  Loaded %d port config records", len(df))
    return df


def load_employees(path: str) -> pd.DataFrame:
    log.info("Loading employee data: %s", path)
    df = pd.read_csv(path)
    _validate_columns(df, [PORT_COL, EMP_ROLE_COL, "Shift 1", "Shift 2", "Shift 3"], "employee_file")

    df = df.melt(
        id_vars=[PORT_COL, EMP_ROLE_COL],
        value_vars=["Shift 1", "Shift 2", "Shift 3"],
        var_name="shift",
        value_name="count"
    )
    df = df[df["count"] > 0]

    log.info("  Loaded %d employee records", len(df))
    return df


# ---------------------------------------------------------------------------
# Phase 2 — Compute lanes and manpower
# ---------------------------------------------------------------------------
def compute_lanes_and_manpower(
    port_df: pd.DataFrame,
    employee_df: pd.DataFrame,
    volume_df: pd.DataFrame,
) -> pd.DataFrame:
    # Grouped by (port, lane_type), not port alone -- the same role can have
    # different headcounts per lane type at the same port (confirmed in
    # real data), so pooling by port only would let a Cargo shortage be
    # silently covered by Passenger headcount and vice versa.
    emp_by_port_lane = {
        key: grp for key, grp in employee_df.groupby([PORT_COL, LANE_TYPE_COL])
    } if not employee_df.empty else {}
    results = []

    for _, port_row in port_df.iterrows():
        port_name    = port_row[PORT_COL]
        lane_type    = port_row[LANE_TYPE_COL]
        direction    = port_row[DIRECTION_COL]
        stage         = port_row[STAGE_COL]
        track_type    = port_row["Type/Track"]
        required_role = port_row[EMP_ROLE_COL]
        process_time  = port_row[PROCESS_TIME_COL]
        max_wait      = port_row[WAIT_TIME_COL]
        lanes_per_emp = port_row[LANES_PER_EMP]

        # Skip rows with missing critical config values
        if (pd.isna(port_row[PCT_COL]) or pd.isna(process_time) or pd.isna(max_wait)
                or pd.isna(lanes_per_emp) or pd.isna(port_row[LANES_COL])):
            log.warning("  Skipping %s | %s | %s | %s — missing config values (stage_pct/process_time/max_wait/lanes/lanes_per_emp)",
                        port_name, lane_type, direction, stage)
            continue

        max_lanes     = int(port_row[LANES_COL])
        lanes_per_emp = float(lanes_per_emp)
        stage_pct     = float(port_row[PCT_COL])
        if 1 < stage_pct <= 100:
            stage_pct /= 100
        if not 0 <= stage_pct <= 1:
            raise ValueError(
                f"Invalid stage percentage for {port_name} | {lane_type} | "
                f"{direction} | {stage}: {port_row[PCT_COL]}"
            )

        # Congestion thresholds from config
        congestion_threshold  = CONGESTION_CFG.get("peak_factor_threshold", float("inf"))
        congested_lanes_per_emp = CONGESTION_CFG.get("congested_lanes_per_emp", lanes_per_emp)

        port_vol = volume_df[
            (volume_df["port"]      == port_name) &
            (volume_df["port_type"] == lane_type) &
            (volume_df["direction"] == direction)
        ]
        if port_vol.empty:
            log.warning("  No volume data for %s %s %s", port_name, lane_type, direction)
            continue

        # Filter volume to the specific type this stage applies to.
        # "Common" means all types (no filter). "Regular,Transit" means either Regular or Transit.
        # All other values (AEO, Regular, Transit, Passenger) filter to that type only.
        if track_type != "Common":
            types = [t.strip() for t in track_type.split(",")]
            port_vol = port_vol[port_vol["Type/Track"].isin(types)]
            if port_vol.empty:
                log.debug("  No volume for %s %s %s type=%s — skipping", port_name, lane_type, direction, track_type)
                continue

        vol_agg = port_vol.groupby(["date", "shift", "hour", "is_weekend"], as_index=False)["volume"].sum()

        for _, vol_row in vol_agg.iterrows():
            date         = vol_row["date"]
            shift        = vol_row["shift"]
            hour         = vol_row["hour"]
            total_volume = vol_row["volume"]
            is_weekend   = vol_row["is_weekend"]

            stage_volume = total_volume * stage_pct

            # Peak factor — weekday/weekend-specific profile for the same traffic stream.
            peak_factor = _lookup_peak_factor(
                port_name, lane_type, direction, track_type, date, is_weekend, hour
            )
            effective_volume = stage_volume

            # Issue 6: reduce lanes_per_emp at congestion peak to reflect real capacity
            effective_lpe = (
                congested_lanes_per_emp if peak_factor >= congestion_threshold
                else lanes_per_emp
            )

            # Ideal lanes from hourly service capacity, with the wait target as a small queue buffer.
            if effective_volume > 0 and process_time > 0 and max_wait > 0:
                hourly_capacity_per_lane = 3600 / process_time
                wait_buffer_per_lane     = max_wait * 60 / process_time
                vehicles_per_lane        = hourly_capacity_per_lane + wait_buffer_per_lane
                ideal_lanes_uncapped     = int(np.ceil(effective_volume / vehicles_per_lane))
                ideal_lanes             = min(ideal_lanes_uncapped, max_lanes)
                ideal_lanes             = max(ideal_lanes, 1)
            else:
                if process_time <= 0 or max_wait <= 0:
                    log.warning("  Skipping %s | %s | %s | %s — process_time or max_wait is 0/missing",
                                port_name, lane_type, direction, stage)
                ideal_lanes_uncapped = 0
                ideal_lanes = 0

            # Issue 5: filter employees by the role required for this specific stage.
            # Stages with no Employee Role (NaN) — e.g. Passport — have no staffing
            # constraint: use ideal_lanes directly.  We cannot do  NaN == NaN  in pandas
            # because that is always False, which would silently collapse lanes_to_open to 1.
            no_role = pd.isna(required_role) or str(required_role).strip().lower() in (
                "none", "nan", "null", "",
            )

            ideal_emp_needed   = 0
            ideal_emp_uncapped = 0
            available_manpower = 0

            if no_role:
                lanes_to_open        = ideal_lanes
                employee_constrained = "No"
                employees_assigned   = 0
                ideal_emp_uncapped   = 0
            else:
                emp_port = emp_by_port_lane.get((port_name, lane_type), pd.DataFrame())
                if not emp_port.empty:
                    role_mask          = emp_port[EMP_ROLE_COL] == required_role
                    available_manpower = int(
                        emp_port[role_mask & (emp_port["shift"] == shift)]["count"].sum()
                    )
                else:
                    available_manpower = 0

                # Employee constraint — reduce lanes if understaffed (using effective_lpe)
                ideal_emp_uncapped = int(np.ceil(ideal_lanes_uncapped / effective_lpe)) if ideal_lanes_uncapped > 0 else 0
                ideal_emp_needed = int(np.ceil(ideal_lanes / effective_lpe)) if ideal_lanes > 0 else 0

                if ideal_emp_needed > 0 and available_manpower < ideal_emp_needed:
                    lanes_to_open        = int(available_manpower * effective_lpe)
                    lanes_to_open        = max(1, lanes_to_open) if stage_volume > 0 else 0
                    employee_constrained = "Yes"
                else:
                    lanes_to_open        = ideal_lanes
                    employee_constrained = "No"

                employees_assigned = int(np.ceil(lanes_to_open / effective_lpe)) if lanes_to_open > 0 else 0

            # No-wait / waiting vehicles (against actual stage_volume, not peak-adjusted)
            lane_capacity    = int(np.round(3600 / process_time * lanes_to_open)) if lanes_to_open > 0 else 0
            stage_volume_int = int(stage_volume)
            vehicles_no_wait = min(stage_volume_int, lane_capacity)
            vehicles_to_wait = max(0, stage_volume_int - lane_capacity)

            # Utilization against today's actual forecast (stage_volume)
            utilization_pct = round(
                stage_volume / lane_capacity * 100, 1
            ) if lane_capacity > 0 else 0.0

            if utilization_pct >= STATUS_CRITICAL:
                status = "Critical"
            elif utilization_pct >= STATUS_WARNING:
                status = "Warning"
            else:
                status = "Normal"

            productivity_per_lane = round(
                vehicles_no_wait / lanes_to_open, 1
            ) if lanes_to_open > 0 else 0.0
            productivity_per_employee = round(
                vehicles_no_wait / employees_assigned, 1
            ) if employees_assigned > 0 else 0.0

            results.append({
                PORT_COL:               port_name,
                LANE_TYPE_COL:          lane_type,
                DIRECTION_COL:          direction,
                STAGE_COL:              stage,
                "Type/Track":           track_type,
                "date":                 date,
                "shift":                shift,
                "hour":                 hour,
                "total_volume":         int(total_volume),
                "stage_volume":         stage_volume_int,
                "peak_factor":          peak_factor,
                "effective_volume":     int(effective_volume),
                "ideal_lanes_uncapped": ideal_lanes_uncapped,
                "ideal_lanes":          ideal_lanes,
                "available_lanes":      max_lanes,
                LANES_COL:              lanes_to_open,
                EMP_ROLE_COL:           required_role,
                "ideal_emp_uncapped":   ideal_emp_uncapped,
                "ideal_emp_needed":     ideal_emp_needed,
                "employees_assigned":   employees_assigned,
                "available_manpower":   available_manpower,
                "employee_constrained": employee_constrained,
                "effective_lanes_per_emp": effective_lpe,
                "lane_capacity":        lane_capacity,
                "vehicles_to_wait":     vehicles_to_wait,
                "vehicles_NO_wait":     vehicles_no_wait,
                "utilization_pct":      utilization_pct,
                "status":               status,
                "productivity_per_lane":     productivity_per_lane,
                "productivity_per_employee": productivity_per_employee,
                PROCESS_TIME_COL:       process_time,
                WAIT_TIME_COL:          max_wait,
                LANES_PER_EMP:          lanes_per_emp,
                "is_weekend":           is_weekend,
            })

    result_df = pd.DataFrame(results)
    log.info("Computed lanes/manpower for %d port/stage/timeslot combinations", len(result_df))
    return result_df


# ---------------------------------------------------------------------------
# Phase 3 — Generate vehicle-stage allocations with type-aware lane assignment
# ---------------------------------------------------------------------------
def generate_vehicle_stage_allocations(
    lanes_df: pd.DataFrame,
    volume_df: pd.DataFrame,
    vid_counter_start: int = 1,
) -> tuple[pd.DataFrame, int]:
    """
    Creates one row per vehicle per stage.
    For Cargo Arrival (Common / Regular,Transit), vehicle types are resolved
    here using _allocate_tags — no Phase 4 relabeling needed.
    Priority types (e.g. AEO) are sorted first so they land on lower lane IDs.
    Returns (vehicle_stage_df, next_vid_counter).
    """
    vehicle_stage_rows = []
    vid_counter = vid_counter_start

    for _, lane_row in lanes_df.iterrows():
        port_name    = lane_row[PORT_COL]
        lane_type    = lane_row[LANE_TYPE_COL]
        direction    = lane_row[DIRECTION_COL]
        stage        = lane_row[STAGE_COL]
        date         = lane_row["date"]
        shift        = lane_row["shift"]
        hour         = lane_row["hour"]
        lanes        = lane_row[LANES_COL]
        no_wait      = lane_row["vehicles_NO_wait"]
        process_time = lane_row[PROCESS_TIME_COL]
        max_wait     = lane_row[WAIT_TIME_COL]

        if lanes <= 0:
            continue

        vol_slice = volume_df[
            (volume_df["port"]      == port_name) &
            (volume_df["port_type"] == lane_type) &
            (volume_df["direction"] == direction) &
            (volume_df["date"]      == date) &
            (volume_df["shift"]     == shift) &
            (volume_df["hour"]      == hour)
        ]

        is_cargo_arrival  = (lane_type == "Cargo" and direction == "Arrival")
        is_exception_port = port_name in EXCEPTION_PORTS  # exception ports keep Common track — no split

        def _add_vehicles(type_labels: list, stage: str) -> None:
            nonlocal vid_counter
            # Sort by priority order so higher-priority types get lower lane IDs
            priority_rank = {t: i for i, t in enumerate(CARGO_COMMON_ORDER)}
            sorted_labels = sorted(type_labels, key=lambda t: priority_rank.get(t, 99))
            for i, type_label in enumerate(sorted_labels):
                vehicle_stage_rows.append({
                    PORT_COL:           port_name,
                    LANE_TYPE_COL:      lane_type,
                    DIRECTION_COL:      direction,
                    "Type/Track":       type_label,
                    "stage":            stage,
                    "date":             date,
                    "shift":            shift,
                    "hour":             hour,
                    "VEHICLE_ID":       f"V{vid_counter}",
                    "LANE_ID":          (i % lanes) + 1,
                    PROCESS_TIME_COL:   process_time,
                    WAIT_TIME_COL:      max_wait,
                    "volume":           1,
                    "vehicles_NO_wait": no_wait,
                })
                vid_counter += 1

        if is_cargo_arrival and not is_exception_port:
            # --- Common → AEO / Transit / Regular ---
            common_total = int(vol_slice[vol_slice["Type/Track"] == "Common"]["volume"].sum())
            if common_total > 0:
                port_proportions = PROPORTIONS.get(port_name, PROPORTIONS.get("default", {}))
                tag_list = _allocate_tags(
                    CARGO_RELABEL_METHOD,
                    CARGO_COMMON_ORDER,
                    {
                        "AEO":     int(vol_slice[vol_slice["Type/Track"] == "AEO"]["volume"].sum()),
                        "Transit": int(vol_slice[vol_slice["Type/Track"] == "Transit"]["volume"].sum()),
                        "Regular": int(vol_slice[vol_slice["Type/Track"] == "Regular"]["volume"].sum()),
                    },
                    port_proportions,
                    common_total,
                )
                _add_vehicles(tag_list, stage)

            # --- Regular,Transit → Regular / Transit ---
            reg_trans_total = int(vol_slice[vol_slice["Type/Track"] == "Regular,Transit"]["volume"].sum())
            if reg_trans_total > 0:
                tag_list = _allocate_tags(
                    CARGO_RELABEL_METHOD,
                    CARGO_REG_TRANS_ORDER,
                    {
                        "Regular": int(vol_slice[vol_slice["Type/Track"] == "Regular"]["volume"].sum()),
                        "Transit": int(vol_slice[vol_slice["Type/Track"] == "Transit"]["volume"].sum()),
                    },
                    port_proportions,
                    reg_trans_total,
                )
                _add_vehicles(tag_list, stage)

        # --- All other types (already typed: AEO, Regular, Transit, Passenger, etc.) ---
        for _, vol_row in vol_slice.iterrows():
            track_type = vol_row["Type/Track"]
            volume     = int(vol_row["volume"])

            if is_cargo_arrival and not is_exception_port and track_type in ["Common", "Regular,Transit"]:
                continue

            _add_vehicles([track_type] * volume, stage)

    vehicle_stage_df = pd.DataFrame(vehicle_stage_rows)
    return vehicle_stage_df, vid_counter


# ---------------------------------------------------------------------------
# Phase 5 — Time metrics
# ---------------------------------------------------------------------------
def compute_time_metrics(
    vehicle_stage_df: pd.DataFrame,
) -> tuple[pd.DataFrame, pd.DataFrame]:
    df = vehicle_stage_df[~vehicle_stage_df["stage"].isin(EXCLUDED_STAGES)].copy()

    group_cols = [
        PORT_COL, LANE_TYPE_COL, DIRECTION_COL, "Type/Track",
        "date", "shift", "hour", "VEHICLE_ID",
    ]

    vehicle_df = df.groupby(group_cols, as_index=False)[PROCESS_TIME_COL].sum()
    vehicle_df = vehicle_df.rename(columns={PROCESS_TIME_COL: "total_process_time_sec"})

    # Rule 32: trim process time outliers above configured quantile (default p99)
    p_upper = vehicle_df["total_process_time_sec"].quantile(OUTLIER_QUANTILE)
    before  = len(vehicle_df)
    vehicle_df = vehicle_df[vehicle_df["total_process_time_sec"] <= p_upper]
    log.debug("  Outlier trim (p%.0f): removed %d/%d vehicle rows", OUTLIER_QUANTILE * 100, before - len(vehicle_df), before)

    vehicle_df = vehicle_df.merge(
        df.groupby(group_cols, as_index=False)[WAIT_TIME_COL].first(),
        on=group_cols
    )
    vehicle_df["total_wait_time_sec"] = vehicle_df[WAIT_TIME_COL] * 60
    vehicle_df["wait_time_pct"] = (
        vehicle_df["total_wait_time_sec"] /
        (vehicle_df["total_wait_time_sec"] + vehicle_df["total_process_time_sec"])
    ) * 100
    vehicle_df["total_process_time_min"] = vehicle_df["total_process_time_sec"] / 60
    vehicle_df["total_wait_time_min"]    = vehicle_df["total_wait_time_sec"] / 60

    daily_group_cols = [PORT_COL, LANE_TYPE_COL, DIRECTION_COL, "Type/Track", "date"]
    daily_df = vehicle_df.groupby(daily_group_cols, as_index=False).agg({
        "total_process_time_sec": ["median", "mean", "quantile"],
        "total_wait_time_sec":    ["median", "mean", "quantile"],
        "wait_time_pct":          ["median", "mean", "quantile"],
    }).round(1)

    daily_df.columns = [
        "_".join(col).rstrip("_") if isinstance(col, tuple) else col
        for col in daily_df.columns
    ]
    daily_df = daily_df.rename(columns={
        "total_process_time_sec_quantile": "total_process_time_sec_p90",
        "total_wait_time_sec_quantile":    "total_wait_time_sec_p90",
        "wait_time_pct_quantile":          "wait_time_pct_p90",
    })

    for col in ["total_process_time_sec_median", "total_process_time_sec_mean", "total_process_time_sec_p90"]:
        daily_df[col.replace("sec", "min")] = daily_df[col] / 60
    for col in ["total_wait_time_sec_median", "total_wait_time_sec_mean", "total_wait_time_sec_p90"]:
        daily_df[col.replace("sec", "min")] = daily_df[col] / 60

    log.info("Computed time metrics for %d vehicles, %d daily rows", len(vehicle_df), len(daily_df))
    return vehicle_df, daily_df


# ---------------------------------------------------------------------------
# Phase 6 — Shift summary (optional)
# ---------------------------------------------------------------------------
def compute_shift_summary(lanes_df: pd.DataFrame) -> pd.DataFrame:
    """Build one operational row per shift from concurrent, not cumulative, demand.

    Lane rows are hourly snapshots for individual processing stages. Summing those
    snapshots across an eight-hour shift makes the same physical lane and employee
    appear eight times. Capacity planning instead needs the peak concurrent demand
    for each physical pool and employee role during that shift.
    """
    if lanes_df.empty:
        return pd.DataFrame()

    shift_cols = [PORT_COL, "date", "shift"]
    pool_cols = shift_cols + [LANE_TYPE_COL, DIRECTION_COL, "Type/Track", STAGE_COL]
    working = lanes_df.copy()
    if "available_lanes" not in working:
        working["available_lanes"] = working.get("ideal_lanes", working[LANES_COL])

    pool_peaks = working.groupby(pool_cols, as_index=False).agg({
        "ideal_lanes_uncapped": "max",
        "available_lanes": "max",
        "utilization_pct": "max",
    })
    pool_peaks["lane_gap"] = (
        pool_peaks["ideal_lanes_uncapped"] - pool_peaks["available_lanes"]
    ).clip(lower=0)
    pool_peaks["has_capacity_issue"] = pool_peaks["lane_gap"] > 0

    bottlenecks = (
        pool_peaks.sort_values(
            shift_cols + ["lane_gap", "utilization_pct"],
            ascending=[True, True, True, False, False],
        )
        .groupby(shift_cols, as_index=False)
        .first()
        [shift_cols + [
            STAGE_COL, LANE_TYPE_COL, DIRECTION_COL,
            "ideal_lanes_uncapped", "available_lanes", "lane_gap",
        ]]
        .rename(columns={
            STAGE_COL: "bottleneck_stage",
            LANE_TYPE_COL: "bottleneck_lane_type",
            DIRECTION_COL: "bottleneck_direction",
            "ideal_lanes_uncapped": "bottleneck_required_lanes",
            "available_lanes": "bottleneck_available_lanes",
            "lane_gap": "bottleneck_lane_gap",
        })
    )
    capacity_issues = (
        pool_peaks.groupby(shift_cols, as_index=False)["has_capacity_issue"]
        .sum()
        .rename(columns={"has_capacity_issue": "capacity_issue_count"})
    )

    # These totals are retained for API/database compatibility only. They add
    # distinct processing pools and must never be presented as the number of
    # physical entry lanes at the port.
    summary_df = pool_peaks.groupby(shift_cols, as_index=False).agg({
        "ideal_lanes_uncapped": "sum",
        "available_lanes": "sum",
        "utilization_pct": "max",
    }).rename(columns={"ideal_lanes_uncapped": "required_lanes"})
    summary_df = summary_df.merge(capacity_issues, on=shift_cols, how="left")
    summary_df = summary_df.merge(bottlenecks, on=shift_cols, how="left")
    summary_df["lanes_to_open"] = summary_df[["required_lanes", "available_lanes"]].min(axis=1)

    role_text = working[EMP_ROLE_COL].astype(str).str.strip().str.lower()
    staffed = working[
        working[EMP_ROLE_COL].notna()
        & ~role_text.isin(["", "none", "nan", "null"])
    ].copy()
    if staffed.empty:
        staff_summary = summary_df[shift_cols].copy()
        staff_summary["required_staff"] = 0
        staff_summary["available_staff"] = 0
        staff_summary["staff_gap"] = 0
        staff_summary["staff_issue_count"] = 0
        staff_summary["bottleneck_role"] = None
        staff_summary["bottleneck_required_staff"] = 0
        staff_summary["bottleneck_available_staff"] = 0
        staff_summary["bottleneck_staff_gap"] = 0
    else:
        role_hour = staffed.groupby(
            shift_cols + [EMP_ROLE_COL, "hour"], as_index=False
        )["ideal_emp_needed"].sum()
        role_peak = role_hour.groupby(
            shift_cols + [EMP_ROLE_COL], as_index=False
        )["ideal_emp_needed"].max()
        # available_manpower is now lane_type-specific (see
        # compute_lanes_and_manpower's emp_by_port_lane fix), so it's
        # duplicated across stage rows *within* a lane type (dedupe via
        # max) but genuinely different *across* lane types (sum them) --
        # taking a flat max across all rows would silently drop every
        # lane type's pool except the single largest one.
        role_available_by_lane = staffed.groupby(
            shift_cols + [LANE_TYPE_COL, EMP_ROLE_COL], as_index=False
        )["available_manpower"].max()
        role_available = role_available_by_lane.groupby(
            shift_cols + [EMP_ROLE_COL], as_index=False
        )["available_manpower"].sum()
        role_summary = role_peak.merge(
            role_available,
            on=shift_cols + [EMP_ROLE_COL],
            how="left",
        ).fillna({"available_manpower": 0})
        role_summary["staff_gap"] = (
            role_summary["ideal_emp_needed"] - role_summary["available_manpower"]
        ).clip(lower=0)
        role_summary["has_staff_issue"] = role_summary["staff_gap"] > 0

        staff_summary = role_summary.groupby(shift_cols, as_index=False).agg({
            "ideal_emp_needed": "sum",
            "available_manpower": "sum",
            "staff_gap": "sum",
            "has_staff_issue": "sum",
        }).rename(columns={
            "ideal_emp_needed": "required_staff",
            "available_manpower": "available_staff",
            "has_staff_issue": "staff_issue_count",
        })
        staff_bottlenecks = (
            role_summary.sort_values(
                shift_cols + ["staff_gap", "ideal_emp_needed"],
                ascending=[True, True, True, False, False],
            )
            .groupby(shift_cols, as_index=False)
            .first()
            [shift_cols + [
                EMP_ROLE_COL, "ideal_emp_needed", "available_manpower", "staff_gap",
            ]]
            .rename(columns={
                EMP_ROLE_COL: "bottleneck_role",
                "ideal_emp_needed": "bottleneck_required_staff",
                "available_manpower": "bottleneck_available_staff",
                "staff_gap": "bottleneck_staff_gap",
            })
        )
        staff_summary = staff_summary.merge(staff_bottlenecks, on=shift_cols, how="left")

    summary_df = summary_df.merge(staff_summary, on=shift_cols, how="left")
    staff_numeric_cols = [
        "required_staff", "available_staff", "staff_gap", "staff_issue_count",
        "bottleneck_required_staff", "bottleneck_available_staff",
        "bottleneck_staff_gap",
    ]
    summary_df[staff_numeric_cols] = summary_df[staff_numeric_cols].fillna(0)
    summary_df["lane_gap"] = (
        summary_df["required_lanes"] - summary_df["available_lanes"]
    ).clip(lower=0)
    summary_df[LANES_COL] = summary_df["lanes_to_open"]
    summary_df["employees_assigned"] = summary_df[["required_staff", "available_staff"]].min(axis=1)
    summary_df["available_manpower"] = summary_df["available_staff"]
    summary_df[LANE_TYPE_COL] = "All"
    summary_df[DIRECTION_COL] = "All"

    def shift_status(row: pd.Series) -> str:
        if row["lane_gap"] > 0 or row["staff_gap"] > 0:
            return "Critical"
        if row["utilization_pct"] >= STATUS_WARNING:
            return "Warning"
        return "Normal"

    summary_df["status"] = summary_df.apply(shift_status, axis=1)

    integer_cols = [
        "required_lanes", "available_lanes", "lanes_to_open", "lane_gap",
        "capacity_issue_count", "bottleneck_required_lanes",
        "bottleneck_available_lanes", "bottleneck_lane_gap",
        "staff_issue_count", "bottleneck_required_staff",
        "bottleneck_available_staff", "bottleneck_staff_gap",
        "required_staff", "available_staff", "staff_gap", LANES_COL,
        "employees_assigned", "available_manpower",
    ]
    summary_df[integer_cols] = summary_df[integer_cols].round().astype(int)
    summary_df = summary_df[
        shift_cols + [LANE_TYPE_COL, DIRECTION_COL, LANES_COL,
                      "required_lanes", "available_lanes", "lanes_to_open", "lane_gap",
                      "capacity_issue_count", "bottleneck_stage",
                      "bottleneck_lane_type", "bottleneck_direction",
                      "bottleneck_required_lanes", "bottleneck_available_lanes",
                      "bottleneck_lane_gap",
                      "employees_assigned", "required_staff", "available_staff", "staff_gap",
                      "staff_issue_count", "bottleneck_role",
                      "bottleneck_required_staff", "bottleneck_available_staff",
                      "bottleneck_staff_gap",
                      "available_manpower", "utilization_pct", "status"]
    ]

    log.info("Computed shift summary for %d shifts", len(summary_df))
    return summary_df


# ---------------------------------------------------------------------------
# Sustained peak enrichment
# ---------------------------------------------------------------------------
def enrich_sustained_peak(lanes_df: pd.DataFrame) -> pd.DataFrame:
    """
    Detect consecutive peak hours (> min_consecutive_hours) per
    port/lane_type/direction/stage/date group and enrich lanes_df with:
      - sustained_peak              : Yes/No
      - sustained_peak_duration     : number of consecutive peak hours
      - sustained_peak_start        : first hour of the streak
      - accumulated_waiting_vehicles: sum of vehicles_to_wait across the streak
      - suggested_extra_lanes       : extra lanes to absorb accumulated overflow
      - suggested_extra_staff       : extra employees for those lanes
    """
    min_consecutive = SUSTAINED_PEAK_CFG.get("min_consecutive_hours", 2)
    pf_threshold    = SUSTAINED_PEAK_CFG.get("peak_factor_threshold", 1.3)

    lanes_df = lanes_df.copy()
    lanes_df["sustained_peak"]               = "No"
    lanes_df["sustained_peak_duration"]       = 0
    lanes_df["sustained_peak_start"]          = np.nan
    lanes_df["accumulated_waiting_vehicles"]  = 0
    lanes_df["suggested_extra_lanes"]         = 0
    lanes_df["suggested_extra_staff"]         = 0

    group_cols = [PORT_COL, LANE_TYPE_COL, DIRECTION_COL, STAGE_COL, "date"]

    for _, group_df in lanes_df.groupby(group_cols):
        sorted_group = group_df.sort_values("hour")
        hours        = sorted_group["hour"].values
        peak_flags   = sorted_group["peak_factor"].values >= pf_threshold
        indices      = sorted_group.index.values

        streaks = _find_consecutive_streaks(hours, peak_flags)

        for streak_start, streak_end, duration in streaks:
            if duration <= min_consecutive:
                continue

            streak_mask = (sorted_group["hour"] >= streak_start) & (sorted_group["hour"] <= streak_end)
            streak_idx  = sorted_group[streak_mask].index

            accumulated_wait = int(sorted_group.loc[streak_idx, "vehicles_to_wait"].sum())

            process_time = sorted_group.loc[streak_idx, PROCESS_TIME_COL].iloc[0]
            lanes_per_emp = sorted_group.loc[streak_idx, LANES_PER_EMP].iloc[0]
            capacity_per_lane = int(np.round(3600 / process_time)) if process_time > 0 else 1

            extra_lanes = int(np.ceil(
                accumulated_wait / (capacity_per_lane * duration)
            )) if accumulated_wait > 0 else 0

            extra_staff = int(np.ceil(
                extra_lanes / lanes_per_emp
            )) if extra_lanes > 0 and lanes_per_emp > 0 else 0

            lanes_df.loc[streak_idx, "sustained_peak"]               = "Yes"
            lanes_df.loc[streak_idx, "sustained_peak_duration"]       = duration
            lanes_df.loc[streak_idx, "sustained_peak_start"]          = int(streak_start)
            lanes_df.loc[streak_idx, "accumulated_waiting_vehicles"]  = accumulated_wait
            lanes_df.loc[streak_idx, "suggested_extra_lanes"]         = extra_lanes
            lanes_df.loc[streak_idx, "suggested_extra_staff"]         = extra_staff

    sustained_count = (lanes_df["sustained_peak"] == "Yes").sum()
    log.info("Sustained peak enrichment: %d rows flagged across %d groups",
             sustained_count, lanes_df[lanes_df["sustained_peak"] == "Yes"][group_cols].drop_duplicates().shape[0])
    return lanes_df


def _find_consecutive_streaks(
    hours: np.ndarray, peak_flags: np.ndarray
) -> list[tuple[int, int, int]]:
    """
    Given sorted hours and boolean peak_flags, return list of
    (start_hour, end_hour, duration) for each consecutive peak streak.
    """
    streaks = []
    i = 0
    while i < len(hours):
        if not peak_flags[i]:
            i += 1
            continue
        start = i
        while i < len(hours) - 1 and peak_flags[i + 1] and hours[i + 1] == hours[i] + 1:
            i += 1
        duration = i - start + 1
        streaks.append((int(hours[start]), int(hours[i]), duration))
        i += 1
    return streaks


# ---------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------
def main():
    args = parse_args()
    logging.getLogger().setLevel(getattr(logging, args.log_level))

    load_config(args.config)

    log.info("Phase 1: Loading inputs...")
    volume_df   = load_volume(args.volume_file)
    port_df     = load_ports(args.port_file)
    employee_df = load_employees(args.employee_file)

    # Filter volume_df to only include ports with configuration
    configured_ports = set(port_df[PORT_COL].unique())
    volume_df = volume_df[volume_df["port"].isin(configured_ports)]
    log.info("Filtered volume data to configured ports: %s", sorted(configured_ports))

    # Filter employee_df to only include configured ports
    employee_df = employee_df[employee_df[PORT_COL].isin(configured_ports)]
    log.info("Filtered employee data to configured ports")

    log.info("Phase 2: Computing lanes and manpower...")
    lanes_df = compute_lanes_and_manpower(port_df, employee_df, volume_df)
    lanes_df = _validate_lanes_rows(lanes_df, port_df)

    log.info("Phase 2b: Sustained peak analysis...")
    lanes_df = enrich_sustained_peak(lanes_df)

    _add_port_code(lanes_df).to_csv(args.lanes_output, index=False)
    log.info("  Saved: %s  (%d rows)", args.lanes_output, len(lanes_df))

    # Phases 3–4: process one date at a time to avoid loading all vehicle rows into memory
    dates = sorted(lanes_df["date"].unique())
    log.info("Phase 3-4: Vehicle allocation + time metrics — streaming %d dates...", len(dates))

    vs_written = False
    vl_written = False
    daily_frames = []
    vid_counter  = 1
    total_vs = 0
    total_vl = 0

    for date in dates:
        log.info("  Date %s ...", date)
        lanes_slice  = lanes_df[lanes_df["date"] == date]
        volume_slice = volume_df[volume_df["date"] == date]

        vehicle_stage_df, vid_counter = generate_vehicle_stage_allocations(
            lanes_slice, volume_slice, vid_counter_start=vid_counter
        )
        total_vs += len(vehicle_stage_df)
        _add_port_code(vehicle_stage_df).to_csv(
            args.vehicle_stage_level_output,
            mode="a", index=False, header=not vs_written
        )
        vs_written = True

        vehicle_df, daily_df = compute_time_metrics(vehicle_stage_df)
        total_vl += len(vehicle_df)
        _add_port_code(vehicle_df).to_csv(
            args.vehicle_level_output,
            mode="a", index=False, header=not vl_written
        )
        vl_written = True
        daily_frames.append(daily_df)

        del vehicle_stage_df, vehicle_df

    log.info("  Saved: %s  (%d rows)", args.vehicle_stage_level_output, total_vs)
    log.info("  Saved: %s  (%d rows)", args.vehicle_level_output, total_vl)

    daily_combined = pd.concat(daily_frames, ignore_index=True)
    _add_port_code(daily_combined).to_csv(args.daily_total_time_output, index=False)
    log.info("  Saved: %s  (%d rows)", args.daily_total_time_output, len(daily_combined))

    if args.shift_summary_output:
        log.info("Phase 5: Computing shift summary...")
        shift_df = compute_shift_summary(lanes_df)
        _add_port_code(shift_df).to_csv(args.shift_summary_output, index=False)
        log.info("  Saved: %s  (%d rows)", args.shift_summary_output, len(shift_df))

    log.info("QMO processing complete.")


if __name__ == "__main__":
    main()
