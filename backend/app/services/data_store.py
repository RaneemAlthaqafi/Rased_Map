"""
In-memory data store backed by a parsed Excel DataFrame.
On startup, loads from disk if a previously uploaded file exists.
Thread-safe via a simple lock.
"""
from __future__ import annotations

import math
import sqlite3
import threading
from pathlib import Path

import pandas as pd

from ..models.schemas import (
    DailyTraffic,
    HeatmapPoint,
    PortMeta,
    PortSummary,
)
from ..config import DATABASE_PATH, PORT_COUNTRY_MAP
from .excel_parser import parse_excel, parse_actuals, parse_aligned_forecast, parse_events

_lock = threading.Lock()
_df: pd.DataFrame | None = None
_actuals_df: pd.DataFrame | None = None
_aligned_df: pd.DataFrame | None = None
_events_df: pd.DataFrame | None = None

_DATASET_TABLES = {"forecast": "volume_forecasts", "actuals": "map_actuals",
                   "aligned": "map_aligned_forecasts", "events": "map_events"}


def _db_connect() -> sqlite3.Connection:
    DATABASE_PATH.parent.mkdir(parents=True, exist_ok=True)
    return sqlite3.connect(DATABASE_PATH)


def _replace_dataset(kind: str, df: pd.DataFrame) -> None:
    table = _DATASET_TABLES[kind]
    with _db_connect() as connection:
        staging = f"{table}__new"
        connection.execute(f'DROP TABLE IF EXISTS "{staging}"')
        df.to_sql(staging, connection, index=False)
        connection.execute(f'DROP TABLE IF EXISTS "{table}"')
        connection.execute(f'ALTER TABLE "{staging}" RENAME TO "{table}"')
        if kind == "forecast" and {"PORT_CD", "GROUP", "DATE_STR", "HOUR"}.issubset(df.columns):
            connection.execute(
                'CREATE UNIQUE INDEX uq_volume_forecast_slot '
                'ON volume_forecasts (PORT_CD, "GROUP", DATE_STR, HOUR)'
            )


def initialize_from_database() -> dict[str, int]:
    global _df, _actuals_df, _aligned_df, _events_df
    if not DATABASE_PATH.exists():
        return {}
    frames: dict[str, pd.DataFrame] = {}
    with _db_connect() as connection:
        existing = {r[0] for r in connection.execute("SELECT name FROM sqlite_master WHERE type='table'")}
        if "volume_forecasts" not in existing and "map_forecasts" in existing:
            connection.execute('ALTER TABLE "map_forecasts" RENAME TO "volume_forecasts"')
            existing.remove("map_forecasts")
            existing.add("volume_forecasts")
        for kind, table in _DATASET_TABLES.items():
            if table in existing:
                frames[kind] = pd.read_sql_query(f'SELECT * FROM "{table}"', connection)
    targets = {"forecast": "_df", "actuals": "_actuals_df", "aligned": "_aligned_df", "events": "_events_df"}
    with _lock:
        for kind, frame in frames.items():
            globals()[targets[kind]] = frame
    return {kind: len(frame) for kind, frame in frames.items()}


def load_from_disk(path: Path) -> int:
    """Parse the Excel at *path* and populate the in-memory store.

    Returns the number of rows loaded.
    """
    global _df
    df = parse_excel(path)
    _replace_dataset("forecast", df)
    with _lock:
        _df = df
    return len(df)


def load_qmo_volume_from_disk(path: Path) -> int:
    """Load the QMO volume CSV into the canonical Map/QMO forecast table."""
    global _df
    df = pd.read_csv(path)
    df = df.rename(columns={"GGROUP": "GROUP", "DDATE": "DATE", "HHOUR": "HOUR",
                            "LLOWER": "LOWER", "UUPPER": "UPPER"})
    required = {"PORT_CD", "GROUP", "DATE", "HOUR", "PREDICT"}
    missing = required - set(df.columns)
    if missing:
        raise ValueError(f"volume file missing columns: {sorted(missing)}")
    df["DATE_STR"] = pd.to_datetime(df["DATE"], errors="raise").dt.strftime("%Y-%m-%d")
    df["PREDICT_HOUR"] = pd.to_numeric(df["PREDICT"], errors="raise")
    df["GROUP"] = pd.to_numeric(df["GROUP"], errors="raise").astype(int)
    df["PORT_CD"] = pd.to_numeric(df["PORT_CD"], errors="raise").astype(int)
    df["HOUR"] = pd.to_numeric(df["HOUR"], errors="raise").astype(int)
    if "SEGMENT" not in df:
        df["SEGMENT"] = df["GROUP"].map({1: "passengers", 2: "passengers", 3: "cargo", 4: "cargo"})
    if "PORT_NAME" not in df:
        df["PORT_NAME"] = df["PORT_CD"].astype(str)
    df = df.drop_duplicates(subset=["PORT_CD", "GROUP", "DATE_STR", "HOUR"], keep="last")
    _replace_dataset("forecast", df)
    with _lock:
        _df = df
    return len(df)


def get_forecast_dataframe() -> pd.DataFrame:
    with _lock:
        return _df.copy() if _df is not None else pd.DataFrame()


def load_actuals_from_disk(path: Path) -> int:
    """Parse and load the daily-actuals file (second upload channel)."""
    global _actuals_df
    df = parse_actuals(path)
    _replace_dataset("actuals", df)
    with _lock:
        _actuals_df = df
    return int(df["ACTUAL"].notna().sum())


def has_actuals() -> bool:
    with _lock:
        return _actuals_df is not None and len(_actuals_df) > 0


def get_actuals_row_count() -> int:
    with _lock:
        return int(_actuals_df["ACTUAL"].notna().sum()) if _actuals_df is not None else 0


def load_aligned_from_disk(path: Path) -> int:
    """Parse and load the canonical daily-aligned forecast file."""
    global _aligned_df
    df = parse_aligned_forecast(path)
    _replace_dataset("aligned", df)
    with _lock:
        _aligned_df = df
    return len(df)


def has_aligned() -> bool:
    with _lock:
        return _aligned_df is not None and len(_aligned_df) > 0


def get_aligned_row_count() -> int:
    with _lock:
        return len(_aligned_df) if _aligned_df is not None else 0


def load_events_from_disk(path: Path) -> int:
    """Parse and load the regional-events file (KSA + neighbours)."""
    global _events_df
    df = parse_events(path)
    _replace_dataset("events", df)
    with _lock:
        _events_df = df
    return len(df)


def has_events() -> bool:
    with _lock:
        return _events_df is not None and len(_events_df) > 0


def get_events_row_count() -> int:
    with _lock:
        return len(_events_df) if _events_df is not None else 0


def get_events_for_port(
    port_cd: int,
    date: str | None = None,
    date_from: str | None = None,
    date_to: str | None = None,
) -> list[dict]:
    """Return events relevant to a port, filtered by date or date range.

    Relevance is decided by `PORT_COUNTRY_MAP`: each port lists the countries
    whose holidays/events plausibly drive its traffic (KSA always, the neighbour
    facing the crossing, and the regional bucket "ME").
    """
    with _lock:
        df = _events_df.copy() if _events_df is not None else None
    if df is None or df.empty:
        return []

    countries = PORT_COUNTRY_MAP.get(port_cd, ["KSA", "ME"])
    df = df[df["COUNTRY"].isin(countries)]
    if df.empty:
        return []

    if date is not None:
        df = df[df["DATE_STR"] == date]
    else:
        if date_from: df = df[df["DATE_STR"] >= date_from]
        if date_to:   df = df[df["DATE_STR"] <= date_to]

    df = df.sort_values(["DATE_STR", "COUNTRY"])
    out: list[dict] = []

    def optional_text(row: pd.Series, column: str) -> str | None:
        value = str(row.get(column, "")).strip()
        return value if value and value.lower() not in {"nan", "none", "nat"} else None

    for _, r in df.iterrows():
        out.append({
            "date": str(r["DATE_STR"]),
            "country": str(r["COUNTRY"]),
            "name": str(r["EVENT_NAME"]),
            "type": optional_text(r, "EVENT_TYPE"),
            "behavior": optional_text(r, "EVENT_BEHAVIOR"),
            "category": optional_text(r, "EVENT_CATEGORY"),
            "country_ar": optional_text(r, "COUNTRY_AR"),
            "name_ar": optional_text(r, "EVENT_NAME_AR"),
            "type_ar": optional_text(r, "EVENT_TYPE_AR"),
            "behavior_ar": optional_text(r, "EVENT_BEHAVIOR_AR"),
            "category_ar": optional_text(r, "EVENT_CATEGORY_AR"),
        })
    return out


def get_event_dates_for_port(port_cd: int, severities: tuple[str, ...] = ("Major",)) -> list[str]:
    """Return distinct dates that have any event of the given severity for this
    port. Used by the chart to mark bumpy-day candidates with a small badge.
    """
    with _lock:
        df = _events_df.copy() if _events_df is not None else None
    if df is None or df.empty:
        return []
    countries = PORT_COUNTRY_MAP.get(port_cd, ["KSA", "ME"])
    df = df[df["COUNTRY"].isin(countries)]
    if "EVENT_TYPE" in df.columns and severities:
        df = df[df["EVENT_TYPE"].isin(severities)]
    return sorted(df["DATE_STR"].dropna().unique().tolist())


def is_loaded() -> bool:
    with _lock:
        return _df is not None and len(_df) > 0


def _safe_text(v: object) -> str:
    """Return a sanitized text or empty string. Defensive against mojibake / NaN
    that might still slip through despite parser-level cleanup."""
    if v is None: return ""
    s = str(v).strip()
    if not s or s.lower() == "nan": return ""
    bad = sum(1 for ch in s if ch == "\ufffd" or ord(ch) < 32)
    if len(s) and bad / len(s) > 0.2: return ""
    return s


def _is_weekend_date(date_str: object) -> bool:
    try:
        dt = pd.to_datetime(str(date_str), errors="coerce")
    except Exception:
        return False
    if pd.isna(dt):
        return False
    # Saudi operational weekend: Friday/Saturday.
    return int(dt.weekday()) in (4, 5)


def _clean_outlier_values(values: list[float]) -> list[float]:
    finite = sorted(float(v) for v in values if math.isfinite(float(v)))
    if len(finite) < 4:
        return finite
    q1 = _percentile(finite, 25)
    q3 = _percentile(finite, 75)
    if q1 is None or q3 is None:
        return finite
    iqr = q3 - q1
    lower = q1 - (1.5 * iqr)
    upper = q3 + (1.5 * iqr)
    cleaned = [v for v in finite if lower <= v <= upper]
    return cleaned or finite


def _percentile(values: list[float], pct: float) -> float | None:
    finite = sorted(float(v) for v in values if math.isfinite(float(v)))
    if not finite:
        return None
    if len(finite) == 1:
        return finite[0]
    pct = max(0.0, min(100.0, float(pct)))
    pos = (len(finite) - 1) * (pct / 100.0)
    lo = int(math.floor(pos))
    hi = int(math.ceil(pos))
    if lo == hi:
        return finite[lo]
    return finite[lo] + (finite[hi] - finite[lo]) * (pos - lo)


def _port_capacity_profile(by_day: pd.Series, target_date: str) -> dict[str, float | str | None]:
    if by_day.empty:
        return {
            "normal": None,
            "capacity": None,
            "utilization": None,
            "bucket": "weekend" if _is_weekend_date(target_date) else "weekday",
        }

    target_weekend = _is_weekend_date(target_date)
    bucket_values: list[float] = []
    fallback_values: list[float] = []
    for date_key, raw_value in by_day.items():
        try:
            value = float(raw_value)
        except (TypeError, ValueError):
            continue
        if not math.isfinite(value):
            continue
        fallback_values.append(value)
        if _is_weekend_date(date_key) == target_weekend:
            bucket_values.append(value)

    cleaned = _clean_outlier_values(bucket_values or fallback_values)
    if not cleaned:
        return {
            "normal": None,
            "capacity": None,
            "utilization": None,
            "bucket": "weekend" if target_weekend else "weekday",
        }

    normal = _percentile(cleaned, 50)
    capacity = _percentile(cleaned, 90) or _percentile(cleaned, 85) or normal
    if normal is not None and capacity is not None:
        capacity = max(capacity, normal * 1.08, 1.0)

    demand_raw = by_day.get(target_date)
    if demand_raw is None or pd.isna(demand_raw):
        demand_raw = by_day.iloc[-1]
    demand = float(demand_raw) if demand_raw is not None and not pd.isna(demand_raw) else None
    utilization = None
    if demand is not None and capacity is not None and capacity > 0:
        utilization = max(0.0, demand / capacity * 100.0)

    return {
        "normal": normal,
        "capacity": capacity,
        "utilization": utilization,
        "bucket": "weekend" if target_weekend else "weekday",
    }


def get_ports() -> list[PortMeta]:
    with _lock:
        if _df is None:
            return []
        cols = {"PORT_CD", "PORT_NAME", "LATITUDE", "LONGITUDE", "ARRIVAL", "DEPARTURE", "SEGMENT"}
        if not cols.issubset(_df.columns):
            return []
        ports = (
            _df[list(cols)]
            .drop_duplicates(subset=["PORT_CD", "SEGMENT"])
            .sort_values("PORT_CD")
        )
        return [
            PortMeta(
                port_cd=int(r["PORT_CD"]),
                port_name=_safe_text(r.get("PORT_NAME")),
                latitude=float(r["LATITUDE"]),
                longitude=float(r["LONGITUDE"]),
                arrival=_safe_text(r.get("ARRIVAL")),
                departure=_safe_text(r.get("DEPARTURE")),
                segment=_safe_text(r.get("SEGMENT")),
            )
            for _, r in ports.iterrows()
        ]


def get_port_summary() -> list[PortSummary]:
    """Aggregated per-port summary.

    For the legacy schema (with VOLUME column) we aggregate VOLUME directly.
    For the forecast schema (no VOLUME) we synthesize a summary from the
    predictions so the map markers and nationwide KPIs reflect *real* numbers
    rather than simulation noise.
    """
    with _lock:
        df = _df.copy() if _df is not None else None
        aligned = _aligned_df.copy() if _aligned_df is not None else None

    # ── Forecast-schema fallback: build summary from aligned/hourly predictions ──
    if (df is None or "VOLUME" not in df.columns):
        with _lock:
            actuals_local = _actuals_df.copy() if _actuals_df is not None else None
        # Prefer aligned daily forecast; fall back to hourly aggregation.
        src: pd.DataFrame | None = None
        if aligned is not None and len(aligned) > 0:
            src = aligned[["DATE_STR", "PORT_CD", "GROUP", "PREDICTED"]].copy()
            # Some "aligned" uploads are hourly/transaction exports where the
            # daily FF value is repeated across several rows. Keep one daily
            # value per port/group so averages and peaks are not inflated.
            src = src.drop_duplicates(subset=["DATE_STR", "PORT_CD", "GROUP"], keep="first")
        elif df is not None and "PREDICTED" in df.columns and "GROUP" in df.columns:
            tmp = df.drop_duplicates(subset=["DATE_STR", "PORT_CD", "GROUP"], keep="first")
            src = tmp[["DATE_STR", "PORT_CD", "GROUP", "PREDICTED"]].copy()
        if src is None or src.empty:
            return []

        # Pick a "today" date that exists in the data. Prefer the actual server
        # date; otherwise fall back to the latest date in the predictions so the
        # "today" KPIs always reflect realistic numbers.
        from datetime import datetime
        server_today = datetime.utcnow().strftime("%Y-%m-%d")
        all_dates = sorted(src["DATE_STR"].unique())
        if server_today in all_dates:
            today_date = server_today
        else:
            # Pick the closest date >= today, or the latest available date.
            future = [d for d in all_dates if d >= server_today]
            today_date = future[0] if future else all_dates[-1]

        # Pull port metadata (lat/lng/name) from whichever source has it.
        meta_src = df if (df is not None and {"PORT_CD", "LATITUDE", "LONGITUDE", "PORT_NAME"}.issubset(df.columns)) else None

        # Today's actuals only — narrow to a single date BEFORE building the
        # lookup. With a multi-year actuals file (80k+ rows) this is the
        # difference between an O(N) iteration on every request vs. O(today's
        # rows) ≈ 36. Cuts /api/ports/summary from ~1.1s to <50ms.
        act_lookup_local: dict[tuple[int, int], float] = {}
        if actuals_local is not None and len(actuals_local) > 0:
            today_acts = actuals_local[
                (actuals_local["DATE_STR"] == today_date) & actuals_local["ACTUAL"].notna()
            ]
            if len(today_acts):
                for _, r in today_acts.iterrows():
                    act_lookup_local[(int(r["PORT_CD"]), int(r["GROUP"]))] = float(r["ACTUAL"])

        out: list[PortSummary] = []
        for pc, grp in src.groupby("PORT_CD"):
            preds = grp["PREDICTED"].dropna()
            if preds.empty:
                continue
            by_day = grp.groupby("DATE_STR")["PREDICTED"].sum()
            if by_day.empty:
                continue
            capacity_profile = _port_capacity_profile(by_day, today_date)
            normal_daily = capacity_profile["normal"]
            capacity_daily = capacity_profile["capacity"]
            capacity_utilization = capacity_profile["utilization"]

            # Per-class daily aggregates (passenger = groups 1+2, cargo = 3+4).
            pax = grp[grp["GROUP"].isin([1, 2])]
            crg = grp[grp["GROUP"].isin([3, 4])]
            pax_by_day = pax.groupby("DATE_STR")["PREDICTED"].sum() if not pax.empty else pd.Series(dtype=float)
            crg_by_day = crg.groupby("DATE_STR")["PREDICTED"].sum() if not crg.empty else pd.Series(dtype=float)
            pax_avg = float(pax_by_day.mean()) if len(pax_by_day) > 0 else None
            crg_avg = float(crg_by_day.mean()) if len(crg_by_day) > 0 else None

            # Today's predicted totals for this port.
            today_pax_pred = float(pax_by_day.get(today_date, 0.0)) if len(pax_by_day) > 0 else None
            today_crg_pred = float(crg_by_day.get(today_date, 0.0)) if len(crg_by_day) > 0 else None

            # Today's actuals (if uploaded).
            today_pax_act = sum(
                act_lookup_local.get((int(pc), g), 0.0)
                for g in (1, 2)
                if (int(pc), g) in act_lookup_local
            )
            today_crg_act = sum(
                act_lookup_local.get((int(pc), g), 0.0)
                for g in (3, 4)
                if (int(pc), g) in act_lookup_local
            )
            today_pax_act = today_pax_act if today_pax_act > 0 else None
            today_crg_act = today_crg_act if today_crg_act > 0 else None

            seg_label = "ركاب" if (grp["GROUP"].isin([1, 2]).any() and not grp["GROUP"].isin([3, 4]).any()) else "شحن"
            arr = ""
            dep = ""
            lat = lng = 0.0
            name = str(int(pc))
            if meta_src is not None:
                m = meta_src[meta_src["PORT_CD"] == pc].head(1)
                if not m.empty:
                    lat = float(m.iloc[0]["LATITUDE"])
                    lng = float(m.iloc[0]["LONGITUDE"])
                    safe_name = _safe_text(m.iloc[0].get("PORT_NAME"))
                    if safe_name:
                        name = safe_name
                    arr = _safe_text(m.iloc[0].get("ARRIVAL"))
                    dep = _safe_text(m.iloc[0].get("DEPARTURE"))
            out.append(PortSummary(
                port_cd=int(pc),
                port_name=name,
                latitude=lat,
                longitude=lng,
                segment=seg_label,
                arrival=arr,
                departure=dep,
                total_volume=float(by_day.sum()),
                avg_daily_volume=round(float(normal_daily if normal_daily is not None else by_day.mean()), 1),
                max_daily_volume=round(float(capacity_daily if capacity_daily is not None else by_day.max()), 1),
                normal_daily_volume=round(float(normal_daily), 1) if normal_daily is not None else None,
                capacity_daily_volume=round(float(capacity_daily), 1) if capacity_daily is not None else None,
                capacity_utilization_pct=round(float(capacity_utilization), 1) if capacity_utilization is not None else None,
                capacity_baseline_type=str(capacity_profile["bucket"]),
                days_count=int(by_day.shape[0]),
                date_min=str(grp["DATE_STR"].min()),
                date_max=str(grp["DATE_STR"].max()),
                passenger_avg_daily=round(pax_avg, 1) if pax_avg is not None else None,
                cargo_avg_daily=round(crg_avg, 1) if crg_avg is not None else None,
                today_predicted_passenger=round(today_pax_pred, 1) if today_pax_pred is not None else None,
                today_predicted_cargo=round(today_crg_pred, 1) if today_crg_pred is not None else None,
                today_actual_passenger=round(today_pax_act, 1) if today_pax_act is not None else None,
                today_actual_cargo=round(today_crg_act, 1) if today_crg_act is not None else None,
                today_date=today_date,
            ))
        return sorted(out, key=lambda p: -p.total_volume)

    if "VOLUME" not in df.columns:
        return []

    grouped = df.groupby(["PORT_CD", "PORT_NAME", "LATITUDE", "LONGITUDE", "SEGMENT", "ARRIVAL", "DEPARTURE"])
    out: list[PortSummary] = []
    for key, group in grouped:
        vol = group["VOLUME"].dropna()
        if vol.empty:
            continue
        today_date = str(group["DATE_STR"].max())
        by_day = group.groupby("DATE_STR")["VOLUME"].sum()
        capacity_profile = _port_capacity_profile(by_day, today_date)
        normal_daily = capacity_profile["normal"]
        capacity_daily = capacity_profile["capacity"]
        capacity_utilization = capacity_profile["utilization"]
        out.append(PortSummary(
            port_cd=int(key[0]),
            port_name=str(key[1]),
            latitude=float(key[2]),
            longitude=float(key[3]),
            segment=str(key[4]),
            arrival=str(key[5]),
            departure=str(key[6]),
            total_volume=float(vol.sum()),
            avg_daily_volume=round(float(normal_daily if normal_daily is not None else by_day.mean()), 1),
            max_daily_volume=round(float(capacity_daily if capacity_daily is not None else by_day.max()), 1),
            normal_daily_volume=round(float(normal_daily), 1) if normal_daily is not None else None,
            capacity_daily_volume=round(float(capacity_daily), 1) if capacity_daily is not None else None,
            capacity_utilization_pct=round(float(capacity_utilization), 1) if capacity_utilization is not None else None,
            capacity_baseline_type=str(capacity_profile["bucket"]),
            days_count=len(vol),
            date_min=str(group["DATE_STR"].min()),
            date_max=str(group["DATE_STR"].max()),
        ))
    return sorted(out, key=lambda p: -p.total_volume)


def get_daily_traffic(
    port_cd: int | None = None,
    date_from: str | None = None,
    date_to: str | None = None,
    segment: str | None = None,
    limit: int = 500,
) -> list[DailyTraffic]:
    with _lock:
        if _df is None:
            return []
        df = _df.copy()

    if port_cd is not None:
        df = df[df["PORT_CD"] == port_cd]
    if segment:
        df = df[df["SEGMENT"] == segment]
    if date_from:
        df = df[df["DATE_STR"] >= date_from]
    if date_to:
        df = df[df["DATE_STR"] <= date_to]

    df = df.sort_values("DATE").tail(limit)

    out: list[DailyTraffic] = []
    for _, r in df.iterrows():
        out.append(DailyTraffic(
            port_cd=int(r["PORT_CD"]),
            date=str(r["DATE_STR"]),
            volume=float(r["VOLUME"]) if pd.notna(r.get("VOLUME")) else 0,
            steady_volume=float(r["STEADY_VOLUME"]) if pd.notna(r.get("STEADY_VOLUME")) else None,
            return_volume=float(r["RETURN_VOLUME"]) if pd.notna(r.get("RETURN_VOLUME")) else None,
            return_lag1=float(r["RETURN_LAG1"]) if pd.notna(r.get("RETURN_LAG1")) else None,
            return_lag2=float(r["RETURN_LAG2"]) if pd.notna(r.get("RETURN_LAG2")) else None,
            return_lag3=float(r["RETURN_LAG3"]) if pd.notna(r.get("RETURN_LAG3")) else None,
            return_lag4=float(r["RETURN_LAG4"]) if pd.notna(r.get("RETURN_LAG4")) else None,
            return_lag5=float(r["RETURN_LAG5"]) if pd.notna(r.get("RETURN_LAG5")) else None,
            return_lag6=float(r["RETURN_LAG6"]) if pd.notna(r.get("RETURN_LAG6")) else None,
            return_lag7=float(r["RETURN_LAG7"]) if pd.notna(r.get("RETURN_LAG7")) else None,
            tavg=float(r["TAVG"]) if pd.notna(r.get("TAVG")) else None,
            tmin=float(r["TMIN"]) if pd.notna(r.get("TMIN")) else None,
            tmax=float(r["TMAX"]) if pd.notna(r.get("TMAX")) else None,
            wspd=float(r["WSPD"]) if pd.notna(r.get("WSPD")) else None,
            prcp=float(r["PRCP"]) if pd.notna(r.get("PRCP")) else None,
            ramadan=int(r.get("RAMADAN", 0)),
            eid_ul_fitr=int(r.get("EID_UL_FITR", 0)),
            eid_ul_adha=int(r.get("EID_UL_ADHA", 0)),
            ksa_holiday=int(r.get("KSA_HOLIDAY", 0)),
            salary_week=int(r.get("SALARY_WEEK", 0)),
            segment=str(r.get("SEGMENT", "")),
        ))
    return out


def get_heatmap(port_cd: int | None = None) -> list[HeatmapPoint]:
    with _lock:
        if _df is None:
            return []
        df = _df.copy()

    if "VOLUME" not in df.columns:
        return []

    if port_cd is not None:
        df = df[df["PORT_CD"] == port_cd]

    # Aggregate latest 7 days per port as a proxy for "current" heat.
    latest_date = df["DATE"].max()
    week_ago = latest_date - pd.Timedelta(days=7)
    recent = df[df["DATE"] >= week_ago]

    agg = recent.groupby(["PORT_CD", "LATITUDE", "LONGITUDE"]).agg(
        avg_vol=("VOLUME", "mean"),
    ).reset_index()

    max_vol = agg["avg_vol"].max() if len(agg) else 1
    if max_vol == 0:
        max_vol = 1

    return [
        HeatmapPoint(
            latitude=float(r["LATITUDE"]),
            longitude=float(r["LONGITUDE"]),
            intensity=round(float(r["avg_vol"]) / max_vol, 3),
        )
        for _, r in agg.iterrows()
    ]


def has_forecast_schema() -> bool:
    """True if the uploaded file contains the forecast schema (GROUP + PREDICTED)."""
    with _lock:
        if _df is None:
            return False
        return "GROUP" in _df.columns and ("PREDICTED" in _df.columns or "ACTUAL" in _df.columns)


def _direction(g: int) -> str:
    return "in" if g in (1, 3) else "out"


def _segment_of(g: int) -> str:
    return "passengers" if g in (1, 2) else "cargo"


def get_forecast_rows(
    port_cd: int | None = None,
    group: int | None = None,
    date_from: str | None = None,
    date_to: str | None = None,
) -> list[dict]:
    """Daily forecast rows joined with daily-actuals.

    Source priority for the predicted value (and CI bands):
      1. Aligned canonical daily file (PROD_BEST_FORECAST + CFE_UPPER/LOWER) — preferred.
      2. Hourly predictions file aggregated to daily (FF as predicted; LLOWER/UUPPER as CI).
      3. Empty.

    Actual values always come from the separately-uploaded daily-actuals file.
    """
    with _lock:
        aligned = _aligned_df.copy() if _aligned_df is not None else None
        df = _df.copy() if _df is not None else None
        actuals = _actuals_df.copy() if _actuals_df is not None else None

    # Build actuals lookup once (used regardless of which source we pick).
    # Build the actuals lookup. Apply the SAME port/group/date filters here
    # (BEFORE iterating) so we don't walk the entire 80k-row history just to
    # serve a 30-day window for one port. With the new dataset this drops
    # /api/forecast from ~1.1s to <50ms.
    act_lookup: dict[tuple[int, int, str], float] = {}
    if actuals is not None and len(actuals) > 0:
        a = actuals[actuals["ACTUAL"].notna()]
        if port_cd is not None: a = a[a["PORT_CD"] == port_cd]
        if group is not None: a = a[a["GROUP"] == group]
        if date_from: a = a[a["DATE_STR"] >= date_from]
        if date_to: a = a[a["DATE_STR"] <= date_to]
        if len(a):
            for _, r in a.iterrows():
                act_lookup[(int(r["PORT_CD"]), int(r["GROUP"]), str(r["DATE_STR"]))] = float(r["ACTUAL"])

    # ── Source 1: aligned canonical daily file ─────────────────────────────
    # Build a single response from the union of dates across {aligned, actuals,
    # hourly}. This is critical because the aligned file usually starts at the
    # forecast horizon (e.g. 4/24+) while the actuals file holds historical
    # observations (e.g. 4/5–4/19). Filtering only on aligned dates would drop
    # all historical actuals from the chart.
    if aligned is not None and len(aligned) > 0:
        # Build a predicted lookup from aligned: (pc, g, date) -> (pred, lo, hi)
        a = aligned.copy()
        if port_cd is not None: a = a[a["PORT_CD"] == port_cd]
        if group is not None: a = a[a["GROUP"] == group]

        pred_lookup: dict[tuple[int, int, str], tuple[float | None, float | None, float | None]] = {}
        for _, r in a.iterrows():
            g = int(r["GROUP"])
            if g not in (1, 2, 3, 4):
                continue
            pc = int(r["PORT_CD"])
            ds = str(r["DATE_STR"])
            pred = r.get("PREDICTED")
            lo = r.get("CI_LOWER")
            hi = r.get("CI_UPPER")
            pred_lookup[(pc, g, ds)] = (
                float(pred) if pd.notna(pred) else None,
                float(lo) if pd.notna(lo) else None,
                float(hi) if pd.notna(hi) else None,
            )

        # Union of keys from predicted + actual sources, filtered by query.
        keys: set[tuple[int, int, str]] = set(pred_lookup.keys())
        for k in act_lookup.keys():
            pc, g, ds = k
            if port_cd is not None and pc != port_cd: continue
            if group is not None and g != group: continue
            keys.add(k)

        # Apply date range filter
        def _in_range(ds: str) -> bool:
            if date_from and ds < date_from: return False
            if date_to and ds > date_to: return False
            return True

        out: list[dict] = []
        for pc, g, ds in sorted(keys, key=lambda k: (k[0], k[1], k[2])):
            if not _in_range(ds):
                continue
            if g not in (1, 2, 3, 4):
                continue
            pred_tuple = pred_lookup.get((pc, g, ds), (None, None, None))
            out.append({
                "port_cd": pc,
                "date": ds,
                "group": g,
                "direction": _direction(g),
                "segment": _segment_of(g),
                "predicted": pred_tuple[0],
                "predicted_lower": pred_tuple[1],
                "predicted_upper": pred_tuple[2],
                "actual": act_lookup.get((pc, g, ds)),
            })
        return out

    # ── Source 2: hourly predictions aggregated to daily ──────────────────
    if df is None or "GROUP" not in df.columns:
        # No predictions at all — still return actual-only rows so the
        # historical chart works even when only the actuals file is uploaded.
        out_act: list[dict] = []
        for k, v in act_lookup.items():
            pc, g, ds = k
            if port_cd is not None and pc != port_cd: continue
            if group is not None and g != group: continue
            if date_from and ds < date_from: continue
            if date_to and ds > date_to: continue
            if g not in (1, 2, 3, 4): continue
            out_act.append({
                "port_cd": pc, "date": ds, "group": g,
                "direction": _direction(g), "segment": _segment_of(g),
                "predicted": None, "predicted_lower": None, "predicted_upper": None,
                "actual": v,
            })
        return sorted(out_act, key=lambda x: (x["port_cd"], x["group"], x["date"]))

    if port_cd is not None: df = df[df["PORT_CD"] == port_cd]
    if group is not None: df = df[df["GROUP"] == group]

    if "HOUR" in df.columns:
        agg_keys = ["DATE_STR", "PORT_CD", "GROUP"]
        df = df.drop_duplicates(subset=agg_keys, keep="first").reset_index(drop=True)

    # Build prediction lookup from hourly file
    pred_lookup2: dict[tuple[int, int, str], tuple[float | None, float | None, float | None]] = {}
    for _, r in df.iterrows():
        g = int(r.get("GROUP", 0) or 0)
        if g not in (1, 2, 3, 4):
            continue
        pc = int(r["PORT_CD"]) if pd.notna(r.get("PORT_CD")) else 0
        ds = str(r["DATE_STR"])
        pred = r.get("PREDICTED")
        ci_lower = r.get("CFE_LOWER")
        ci_upper = r.get("CFE_UPPER")
        pred_lookup2[(pc, g, ds)] = (
            float(pred) if pd.notna(pred) else None,
            float(ci_lower) if pd.notna(ci_lower) else None,
            float(ci_upper) if pd.notna(ci_upper) else None,
        )

    keys2: set[tuple[int, int, str]] = set(pred_lookup2.keys())
    for k in act_lookup.keys():
        pc, g, ds = k
        if port_cd is not None and pc != port_cd: continue
        if group is not None and g != group: continue
        keys2.add(k)

    out2: list[dict] = []
    for pc, g, ds in sorted(keys2, key=lambda k: (k[0], k[1], k[2])):
        if date_from and ds < date_from: continue
        if date_to and ds > date_to: continue
        if g not in (1, 2, 3, 4): continue
        pt = pred_lookup2.get((pc, g, ds), (None, None, None))
        out2.append({
            "port_cd": pc, "date": ds, "group": g,
            "direction": _direction(g), "segment": _segment_of(g),
            "predicted": pt[0], "predicted_lower": pt[1], "predicted_upper": pt[2],
            "actual": act_lookup.get((pc, g, ds)),
        })
    return out2


def get_hourly_forecast(
    port_cd: int,
    group: int,
    date: str,
) -> list[dict]:
    """Hourly predictions for a single (port, group, date).

    Returns up to 24 rows: [{ hour: 0..23, predicted: <float> }, ...].
    Per product spec, hourly actuals are NOT tracked — only hourly predictions
    (derived from FF × RATIO, stored as PREDICT_HOUR by the parser).
    """
    with _lock:
        if _df is None:
            return []
        df = _df.copy()

    if "HOUR" not in df.columns or "GROUP" not in df.columns:
        return []

    df = df[(df["PORT_CD"] == port_cd) & (df["GROUP"] == group) & (df["DATE_STR"] == date)]
    if df.empty:
        return []

    df = df.sort_values("HOUR")
    # Hourly prediction value priority:
    #  1. PREDICT_HOUR   (Σ PREDICT across AEO/Transit/Regular)
    #  2. TOTAL_PREDICT  (hourly model output = FF × RATIO)
    #  3. FF × RATIO     (computed on-the-fly if neither exists)

    def pick(r: pd.Series) -> float | None:
        for col in ("PREDICT_HOUR", "TOTAL_PREDICT"):
            v = r.get(col)
            if pd.notna(v):
                return float(v)
        ff = r.get("PREDICTED")
        ratio = r.get("RATIO")
        if pd.notna(ff) and pd.notna(ratio):
            return float(ff) * float(ratio)
        return None

    out: list[dict] = []
    for _, r in df.iterrows():
        h = int(r["HOUR"]) if pd.notna(r.get("HOUR")) else 0
        v = pick(r)
        out.append({
            "port_cd": port_cd,
            "group": group,
            "date": date,
            "hour": h,
            "predicted": v,
        })
    return out


def get_hourly_totals_all_dates(port_cd: int, groups: list[int], *, average: bool = False) -> dict[int, float]:
    """Hourly prediction totals for a port, summed across every date on file
    and across the given groups (e.g. both Arrival+Departure for one lane
    type). Reads live from the currently-loaded upload -- no separate QMO
    sync step needed. Used for "typical busiest hour" signals like the
    shift roster's peak-shift detection, where a single day isn't the point.
    """
    with _lock:
        if _df is None:
            return {}
        df = _df.copy()

    if "HOUR" not in df.columns or "GROUP" not in df.columns:
        return {}

    df = df[(df["PORT_CD"] == port_cd) & (df["GROUP"].isin(groups))]
    if df.empty:
        return {}

    def pick(r: pd.Series) -> float | None:
        for col in ("PREDICT_HOUR", "TOTAL_PREDICT"):
            v = r.get(col)
            if pd.notna(v):
                return float(v)
        ff = r.get("PREDICTED")
        ratio = r.get("RATIO")
        if pd.notna(ff) and pd.notna(ratio):
            return float(ff) * float(ratio)
        return None

    totals: dict[int, float] = {}
    dates_by_hour: dict[int, set] = {}
    for _, r in df.iterrows():
        if not pd.notna(r.get("HOUR")):
            continue
        v = pick(r)
        if v is None:
            continue
        h = int(r["HOUR"])
        totals[h] = totals.get(h, 0.0) + v
        dates_by_hour.setdefault(h, set()).add(str(r.get("DATE_STR", r.get("DATE", "unknown"))))
    return {h: value / len(dates_by_hour[h]) for h, value in totals.items()} if average else totals


def get_date_range() -> tuple[str, str] | None:
    with _lock:
        if _df is None or "DATE_STR" not in _df.columns:
            return None
        return str(_df["DATE_STR"].min()), str(_df["DATE_STR"].max())


def get_row_count() -> int:
    with _lock:
        return len(_df) if _df is not None else 0


def count_unique_ports() -> int:
    """Count distinct PORT_CD values in the loaded data."""
    with _lock:
        if _df is None or "PORT_CD" not in _df.columns:
            return 0
        return int(_df["PORT_CD"].nunique())
