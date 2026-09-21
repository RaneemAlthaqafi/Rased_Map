"""
Parse the RASED traffic Excel into a normalised pandas DataFrame.
Handles various layouts: headers on row 0 or deeper, multiple sheets,
Arabic/English column names, extra whitespace, etc.
"""
from __future__ import annotations

from pathlib import Path

import pandas as pd


# Column aliases — the Excel might use any of these names for a given field.
_ALIASES: dict[str, list[str]] = {
    "DATE": ["DATE", "التاريخ", "DATES", "DT", "DDATE"],
    "PORT_CD": ["PORT_CD", "PORT_CODE", "رمز_المنفذ", "PORTCD"],
    "PORT_NAME": ["PORT_NAME", "PORTNAME", "اسم_المنفذ", "PORT"],
    "VOLUME": ["VOLUME", "VOL", "الحجم", "TOTAL_VOLUME"],
    "SEGMENT": ["SEGMENT", "SEG", "القطاع"],
    "ARRIVAL": ["ARRIVAL", "FROM", "الوصول"],
    "DEPARTURE": ["DEPARTURE", "TO", "المغادرة"],
    "LATITUDE": ["LATITUDE", "LAT"],
    "LONGITUDE": ["LONGITUDE", "LNG", "LON", "LONG"],
    # Forecast-file schema (v1: GROUP/PREDICTED; v2: GGROUP/FF hourly)
    "SERIES_ID": ["SERIES_ID", "SERIESID", "SERIES"],
    "GROUP": ["GROUP", "GROUP_ID", "GGROUP"],
    # FF = daily total forecast in the new hourly schema
    "PREDICTED": ["BEST PREDICTIONS #", "BESTPREDICTIONS", "PREDICTED", "PREDICTION", "FF"],
    "BEST_ALGO": ["BEST PREDICTIONS ALGO", "BEST_PREDICTIONS_ALGO"],
    "ACTUAL": ["ACTUAL", "ACTUALS", "القيم الفعلية"],
    "CFE_LOWER": ["CFE_LOWER", "LLOWER"],
    "CFE_UPPER": ["CFE_UPPER", "UUPPER"],
    "HOUR": ["HOUR", "HHOUR"],
}


def _safe_float(val: object) -> float | None:
    if val is None:
        return None
    s = str(val).strip()
    if s in ("", ".", "nan", "NaN", "None"):
        return None
    try:
        return float(s)
    except (ValueError, TypeError):
        return None


def _is_mojibake(s: object) -> bool:
    """True if a string looks like cp1256/utf-8 mojibake (e.g. '�������').

    The hourly source file ships PORT_NAME as Arabic-encoded bytes mis-decoded
    as latin-1, which renders as the replacement character. We strip these
    here so they never reach the API response — the frontend has authoritative
    Arabic names in PORT_SEEDS keyed by PORT_CD.
    """
    if s is None: return True
    text = str(s).strip()
    if not text: return True
    # Replacement char or stretches of "?" or non-printable byte garbage.
    bad = sum(1 for ch in text if ch == "\ufffd" or ord(ch) < 32)
    if len(text) and bad / len(text) > 0.2:
        return True
    return False


def _clean_text(val: object) -> str | None:
    """Return a stripped string if it's clean ASCII / Arabic / known scripts;
    return None for empty or mojibake garbage."""
    if val is None: return None
    s = str(val).strip()
    if not s or _is_mojibake(s): return None
    return s


def _find_header_row(path: Path, sheet: str | int = 0, max_scan: int = 20) -> int:
    """Scan the first *max_scan* rows of *sheet* looking for a row that
    contains 'DATE' (or an alias). Returns the 0-based row index."""
    raw = pd.read_excel(path, sheet_name=sheet, header=None, nrows=max_scan, engine="openpyxl")
    target_words = {"DATE", "VOLUME", "PORT_CD", "PORT_NAME", "PORT_CODE", "SERIES_ID",
                    "التاريخ", "الحجم", "GGROUP", "DDATE", "TOTAL_PREDICT", "FF"}
    for i, row in raw.iterrows():
        cells = {str(c).strip().upper() for c in row.values if pd.notna(c)}
        if cells & target_words:
            return int(i)  # type: ignore[arg-type]
    return 0  # fallback: assume first row is the header


def _resolve_aliases(columns: list[str]) -> list[str]:
    """Replace known aliases with canonical column names."""
    lookup: dict[str, str] = {}
    for canonical, aliases in _ALIASES.items():
        for alias in aliases:
            lookup[alias] = canonical
    return [lookup.get(c, c) for c in columns]


def detect_schema(path: Path) -> str:
    """Inspect an Excel/CSV header and identify which schema it is.

    Returns hourly, aligned, actuals, events, anomaly, hourly_actuals or unknown.
    Used by the upload endpoints to fail fast with a clear message when a
    file is dropped into the wrong slot.
    """
    try:
        suffix = path.suffix.lower()
        if suffix == ".csv":
            for enc in ("utf-8", "utf-8-sig", "cp1256", "latin-1"):
                try:
                    head = pd.read_csv(path, nrows=1, encoding=enc); break
                except Exception:
                    continue
            cols = {str(c).strip().upper() for c in head.columns}
        else:
            xl = pd.ExcelFile(path, engine="openpyxl")
            # Union of all sheet headers for fuzzy matching
            cols = set()
            for sh in xl.sheet_names:
                try:
                    head = pd.read_excel(path, sheet_name=sh, nrows=1, engine="openpyxl")
                    cols |= {str(c).strip().upper() for c in head.columns}
                except Exception:
                    continue
    except Exception:
        return "unknown"

    # Producer diagnostic files also contain ACTUAL and confidence bounds;
    # identify them before the broader forecast/actuals rules.
    if {"SCENARIO", "SEVERITY", "ACTION", "FORECAST"}.issubset(cols) and {"PORT_CODE", "PORT_CD"} & cols:
        return "anomaly"
    if {"DATETIME", "VOLUME", "GROUP"}.issubset(cols) and {"PORT_CODE", "PORT_CD"} & cols:
        return "hourly_actuals"
    if {"HHOUR", "FF", "TOTAL_PREDICT"} & cols and {"GGROUP", "GROUP"} & cols:
        return "hourly"
    if {"PROD_BEST_FORECAST", "CFE_LOWER", "CFE_UPPER"} & cols:
        return "aligned"
    # Actuals files come in two shapes:
    #   v1: explicit ACTUAL column         (concat, SERIES_ID, DATE, PORT_CODE, GROUP, Actual)
    #   v2: VOLUME + GROUP + DATE + PORT  (table_PORT_VOLUME_DAILY...)
    if {"PORT_CODE", "PORT_CD"} & cols and {"GROUP", "GGROUP"} & cols and {"ACTUAL", "VOLUME"} & cols and "DATE" in cols:
        return "actuals"
    if {"EVENT_NAME", "EVENT_TYPE"} & cols or "COUNTRY" in cols and "EVENT_NAME" in cols:
        return "events"
    if "EVENT_NAME" in cols:
        return "events"
    return "unknown"


def _try_parse_dates(series: pd.Series) -> pd.Series:
    """Try several date formats and return the first that parses ≥80% of values."""
    formats = [None, "%d-%b-%y", "%d-%b-%Y", "%m/%d/%Y", "%Y-%m-%d", "%d/%m/%Y"]
    for fmt in formats:
        if fmt is None:
            parsed = pd.to_datetime(series, errors="coerce", dayfirst=False)
        else:
            parsed = pd.to_datetime(series, errors="coerce", format=fmt)
        if parsed.notna().mean() > 0.8:
            return parsed
    return pd.to_datetime(series, errors="coerce", dayfirst=False)


def parse_excel(path: Path) -> pd.DataFrame:
    """Read the forecasting file (.xlsx, .xls, or .csv) and return a tidy DataFrame.

    For Excel: tries every sheet and picks the one with a DATE column.
    For CSV: reads directly. Auto-detects the header row in both cases.
    """
    suffix = path.suffix.lower()

    # ── CSV fast-path ──────────────────────────────────────────────────────
    if suffix == ".csv":
        return _parse_csv(path)

    # ── Excel ──────────────────────────────────────────────────────────────
    xl = pd.ExcelFile(path, engine="openpyxl")
    sheets = xl.sheet_names

    last_error = "No sheets found in the workbook."

    for sheet in sheets:
        try:
            header_row = _find_header_row(path, sheet)
            df = pd.read_excel(path, sheet_name=sheet, header=header_row, engine="openpyxl")

            # Normalise column names: strip whitespace, uppercase, resolve aliases.
            df.columns = _resolve_aliases([str(c).strip().upper() for c in df.columns])

            # Drop completely empty rows.
            df = df.dropna(how="all")

            if "DATE" not in df.columns:
                last_error = f"Sheet '{sheet}': column 'DATE' not found. Columns: {list(df.columns)[:15]}"
                continue

            # Parse DATE — handles "5-Apr-26", "4/5/2026", ISO, etc.
            df["DATE"] = _try_parse_dates(df["DATE"])
            df = df.dropna(subset=["DATE"])
            if df.empty:
                last_error = f"Sheet '{sheet}': DATE column exists but all values are invalid."
                continue

            df["DATE_STR"] = df["DATE"].dt.strftime("%Y-%m-%d")

            # Coerce numeric columns that might have '.' for missing.
            float_cols = [
                "VOLUME", "STEADY_VOLUME", "RETURN_VOLUME",
                "RETURN_LAG1", "RETURN_LAG2", "RETURN_LAG3", "RETURN_LAG4",
                "RETURN_LAG5", "RETURN_LAG6", "RETURN_LAG7",
                "TAVG", "TMIN", "TMAX", "WSPD", "PRCP", "RAIN_FALL",
                # Forecast columns
                "PREDICTED", "ACTUAL", "CFE_UPPER", "CFE_LOWER", "CFE_CONFIDENCE",
                # v2 hourly columns
                "TOTAL_PREDICT", "RATIO", "PREDICT",
            ]
            for col in float_cols:
                if col in df.columns:
                    df[col] = df[col].apply(_safe_float)

            # Coerce flag columns to int.
            flag_cols = [
                "RAMADAN", "EID_UL_FITR", "EID_UL_ADHA", "KSA_HOLIDAY",
                "SALARY_WEEK",
            ]
            for col in flag_cols:
                if col in df.columns:
                    df[col] = pd.to_numeric(df[col], errors="coerce").fillna(0).astype(int)

            # PORT_CD as int, LAT/LNG as float — clean bad values like '.'
            if "PORT_CD" in df.columns:
                df["PORT_CD"] = pd.to_numeric(df["PORT_CD"], errors="coerce")
            if "GROUP" in df.columns:
                df["GROUP"] = pd.to_numeric(df["GROUP"], errors="coerce").fillna(0).astype(int)
            for coord in ("LATITUDE", "LONGITUDE"):
                if coord in df.columns:
                    df[coord] = df[coord].apply(_safe_float)
            # Strip mojibake from text columns so they never reach API output.
            for txt_col in ("PORT_NAME", "SEGMENT", "ARRIVAL", "DEPARTURE"):
                if txt_col in df.columns:
                    df[txt_col] = df[txt_col].apply(_clean_text)
            geo_cols = [c for c in ("PORT_CD", "LATITUDE", "LONGITUDE") if c in df.columns]
            if geo_cols:
                df = df.dropna(subset=geo_cols)

            # For the new hourly schema (HOUR + TRAN_TYPE_NAME), we keep ALL
            # rows so the /forecast/hourly endpoint can serve hour-level
            # predictions. Daily queries aggregate on the fly via data_store.
            # We still collapse transaction-type rows (AEO/Transit/Regular) to
            # a single row per hour, using the daily-constant FF as PREDICTED
            # and summing PREDICT across transaction types into PREDICT_HOUR.
            if "HOUR" in df.columns and "GROUP" in df.columns:
                hour_keys = [c for c in ["DATE_STR", "PORT_CD", "GROUP", "HOUR"] if c in df.columns]
                if "PREDICT" in df.columns:
                    # Sum per-transaction-type predictions into hourly total
                    hour_sum = df.groupby(hour_keys, as_index=False)["PREDICT"].sum()
                    hour_sum = hour_sum.rename(columns={"PREDICT": "PREDICT_HOUR"})
                    df = df.drop_duplicates(subset=hour_keys, keep="first").reset_index(drop=True)
                    df = df.merge(hour_sum, on=hour_keys, how="left")
                else:
                    df = df.drop_duplicates(subset=hour_keys, keep="first").reset_index(drop=True)

            print(f"[excel_parser] Parsed sheet '{sheet}': {len(df)} rows, columns: {list(df.columns)[:15]}...")
            return df

        except Exception as e:
            last_error = f"Sheet '{sheet}': {e}"
            continue

    raise ValueError(f"Could not find a valid data sheet with a DATE column. Last error: {last_error}")


def _parse_csv(path: Path) -> pd.DataFrame:
    """Parse a CSV file with the same column expectations as the Excel path."""
    # Try common encodings.
    for enc in ("utf-8", "utf-8-sig", "cp1256", "latin-1"):
        try:
            df = pd.read_csv(path, encoding=enc)
            break
        except (UnicodeDecodeError, Exception):
            continue
    else:
        raise ValueError("Could not decode the CSV file with any known encoding.")

    df.columns = _resolve_aliases([str(c).strip().upper() for c in df.columns])
    df = df.dropna(how="all")

    if "DATE" not in df.columns:
        raise ValueError(f"Column 'DATE' not found in the CSV. Columns: {list(df.columns)[:15]}")

    df["DATE"] = _try_parse_dates(df["DATE"])
    df = df.dropna(subset=["DATE"])
    df["DATE_STR"] = df["DATE"].dt.strftime("%Y-%m-%d")

    float_cols = [
        "VOLUME", "STEADY_VOLUME", "RETURN_VOLUME",
        "RETURN_LAG1", "RETURN_LAG2", "RETURN_LAG3", "RETURN_LAG4",
        "RETURN_LAG5", "RETURN_LAG6", "RETURN_LAG7",
        "TAVG", "TMIN", "TMAX", "WSPD", "PRCP", "RAIN_FALL",
        "PREDICTED", "ACTUAL", "CFE_UPPER", "CFE_LOWER", "CFE_CONFIDENCE",
    ]
    for col in float_cols:
        if col in df.columns:
            df[col] = df[col].apply(_safe_float)

    if "GROUP" in df.columns:
        df["GROUP"] = pd.to_numeric(df["GROUP"], errors="coerce").fillna(0).astype(int)

    flag_cols = ["RAMADAN", "EID_UL_FITR", "EID_UL_ADHA", "KSA_HOLIDAY", "SALARY_WEEK"]
    for col in flag_cols:
        if col in df.columns:
            df[col] = pd.to_numeric(df[col], errors="coerce").fillna(0).astype(int)

    if "PORT_CD" in df.columns:
        df["PORT_CD"] = pd.to_numeric(df["PORT_CD"], errors="coerce")
    for coord in ("LATITUDE", "LONGITUDE"):
        if coord in df.columns:
            df[coord] = df[coord].apply(_safe_float)
    geo_cols = [c for c in ("PORT_CD", "LATITUDE", "LONGITUDE") if c in df.columns]
    if geo_cols:
        df = df.dropna(subset=geo_cols)

    if "HOUR" in df.columns and "GROUP" in df.columns:
        hour_keys = [c for c in ["DATE_STR", "PORT_CD", "GROUP", "HOUR"] if c in df.columns]
        if "PREDICT" in df.columns:
            hour_sum = df.groupby(hour_keys, as_index=False)["PREDICT"].sum()
            hour_sum = hour_sum.rename(columns={"PREDICT": "PREDICT_HOUR"})
            df = df.drop_duplicates(subset=hour_keys, keep="first").reset_index(drop=True)
            df = df.merge(hour_sum, on=hour_keys, how="left")
        elif hour_keys:
            df = df.drop_duplicates(subset=hour_keys, keep="first").reset_index(drop=True)

    print(f"[excel_parser] Parsed CSV: {len(df)} rows, columns: {list(df.columns)[:15]}...")
    return df


# ── Actuals parser (daily-actuals second file) ───────────────────────────────

_ACTUALS_ALIASES: dict[str, list[str]] = {
    "DATE": ["DATE", "DDATE", "التاريخ"],
    "PORT_CD": ["PORT_CD", "PORT_CODE", "PORTCD"],
    "GROUP": ["GROUP", "GROUP_ID", "GGROUP"],
    "ACTUAL": ["ACTUAL", "ACTUALS", "القيم الفعلية", "VOLUME"],
    # Don't alias CONCAT → SERIES_ID (would collide with the real SERIES_ID
    # column in the actuals file and produce duplicate-name errors).
    "SERIES_ID": ["SERIES_ID", "SERIESID", "SERIES"],
}


def _pick_actuals_sheet(path: Path) -> int | str:
    """Pick the sheet inside the actuals workbook that has the {DATE, PORT, GROUP,
    Actual} schema. Falls back to the first sheet if none match.
    """
    try:
        xl = pd.ExcelFile(path, engine="openpyxl")
    except Exception:
        return 0
    needed = {"DATE", "PORT_CODE", "GROUP", "ACTUAL"}
    for sh in xl.sheet_names:
        try:
            head = pd.read_excel(path, sheet_name=sh, nrows=1, engine="openpyxl")
            cols_upper = {str(c).strip().upper() for c in head.columns}
            if needed.issubset(cols_upper):
                return sh
            # Allow PORT_CD synonym
            if needed - {"PORT_CODE"} | {"PORT_CD"} <= cols_upper:
                return sh
        except Exception:
            continue
    return xl.sheet_names[0] if xl.sheet_names else 0


def parse_actuals(path: Path) -> pd.DataFrame:
    """Parse the daily-actuals file.

    Expected columns (Sheet1 of the workbook): concat, SERIES_ID, DATE,
    PORT_CODE, GROUP, Actual. Workbooks with a Sheet2 carrying an alternative
    VOLUME schema are detected and skipped automatically — we always pick the
    sheet that has the canonical {DATE, PORT_CODE, GROUP, Actual} columns.
    """
    suffix = path.suffix.lower()
    if suffix == ".csv":
        for enc in ("utf-8", "utf-8-sig", "cp1256", "latin-1"):
            try:
                df = pd.read_csv(path, encoding=enc)
                break
            except (UnicodeDecodeError, Exception):
                continue
        else:
            raise ValueError("Could not decode the actuals CSV with any known encoding.")
    else:
        sheet = _pick_actuals_sheet(path)
        df = pd.read_excel(path, sheet_name=sheet, engine="openpyxl")
        print(f"[excel_parser] Actuals: reading sheet '{sheet}'")

    # Drop blank/garbage columns and the CONCAT row-id column if present (it
    # has no use downstream and only complicates alias resolution).
    drop_cols = [c for c in df.columns if str(c).strip().upper() in {"CONCAT", "SDSD", "UNNAMED: 0"}]
    if drop_cols:
        df = df.drop(columns=drop_cols)

    # Resolve aliases. If after aliasing two columns collide (e.g. SERIES and
    # SERIES_ID both → SERIES_ID), keep the FIRST and drop the rest.
    lookup: dict[str, str] = {}
    for canonical, aliases in _ACTUALS_ALIASES.items():
        for alias in aliases:
            lookup[alias] = canonical
    new_cols = [lookup.get(str(c).strip().upper(), str(c).strip().upper()) for c in df.columns]
    seen: set[str] = set()
    keep_mask: list[bool] = []
    for c in new_cols:
        if c in seen:
            keep_mask.append(False)
        else:
            seen.add(c); keep_mask.append(True)
    df = df.loc[:, keep_mask]
    df.columns = [c for c, k in zip(new_cols, keep_mask) if k]

    required = {"DATE", "PORT_CD", "GROUP", "ACTUAL"}
    missing = required - set(df.columns)
    if missing:
        raise ValueError(f"Actuals file missing required columns: {sorted(missing)}. Found: {list(df.columns)[:15]}")

    df = df.dropna(how="all")
    df["DATE"] = _try_parse_dates(df["DATE"])
    df = df.dropna(subset=["DATE"])
    df["DATE_STR"] = df["DATE"].dt.strftime("%Y-%m-%d")
    df["PORT_CD"] = pd.to_numeric(df["PORT_CD"], errors="coerce")
    df["GROUP"] = pd.to_numeric(df["GROUP"], errors="coerce")
    df["ACTUAL"] = df["ACTUAL"].apply(_safe_float)
    df = df.dropna(subset=["PORT_CD", "GROUP"])
    df["PORT_CD"] = df["PORT_CD"].astype(int)
    df["GROUP"] = df["GROUP"].astype(int)

    # Sanity: drop unrealistic placeholder rows (e.g. negatives, zeros that
    # collide with "no actual" semantics — empty cells become NaN, not 0).
    n_before = len(df)
    df = df[(df["ACTUAL"].isna()) | (df["ACTUAL"] >= 0)]
    if len(df) < n_before:
        print(f"[excel_parser] Dropped {n_before - len(df)} actuals rows with negative values")

    detail_rows = len(df)
    df = (
        df.groupby(["DATE_STR", "PORT_CD", "GROUP"], as_index=False)
        .agg(ACTUAL=("ACTUAL", lambda values: values.sum(min_count=1)))
    )
    if len(df) < detail_rows:
        print(
            f"[excel_parser] Aggregated actuals from {detail_rows} detail rows "
            f"to {len(df)} daily port/group rows"
        )

    present = int(df["ACTUAL"].notna().sum())
    print(f"[excel_parser] Parsed actuals: {len(df)} rows, "
          f"{present} with values, "
          f"{df['PORT_CD'].nunique()} ports, {df['GROUP'].nunique()} groups, "
          f"date range {df['DATE_STR'].min()} -> {df['DATE_STR'].max()}")
    return df[["DATE_STR", "PORT_CD", "GROUP", "ACTUAL"]].reset_index(drop=True)


# ── Aligned daily-forecast parser ───────────────────────────────────────────

_ALIGNED_ALIASES: dict[str, list[str]] = {
    "DATE": ["DATE", "DDATE", "التاريخ"],
    "PORT_CD": ["PORT_CD", "PORT_CODE", "PORTCD"],
    "GROUP": ["GROUP", "GROUP_ID", "GGROUP"],
    "SOURCE": ["SOURCE", "TYPE"],
    "PREDICTED": ["PROD_BEST_FORECAST", "PREDICTED", "BEST_FORECAST", "FF"],
    "CI_UPPER": ["CFE_UPPER", "CI_UPPER", "UPPER", "UUPPER"],
    "CI_LOWER": ["CFE_LOWER", "CI_LOWER", "LOWER", "LLOWER"],
}


def parse_aligned_forecast(path: Path) -> pd.DataFrame:
    """Parse the canonical daily-aligned forecast file.

    Expected columns: DATE, PORT_CODE, GROUP, SOURCE, CFE_UPPER, CFE_LOWER,
    PROD_BEST_FORECAST. SOURCE distinguishes PASSENGER vs CARGO traffic class.

    Returns a tidy DataFrame: DATE_STR, PORT_CD, GROUP, SOURCE, PREDICTED,
    CI_LOWER, CI_UPPER. This is the **canonical** daily forecast — preferred
    over the hourly file when both are loaded.
    """
    suffix = path.suffix.lower()
    if suffix == ".csv":
        for enc in ("utf-8", "utf-8-sig", "cp1256", "latin-1"):
            try:
                df = pd.read_csv(path, encoding=enc)
                break
            except (UnicodeDecodeError, Exception):
                continue
        else:
            raise ValueError("Could not decode the aligned-forecast CSV.")
    else:
        df = pd.read_excel(path, engine="openpyxl")

    lookup: dict[str, str] = {}
    for canonical, aliases in _ALIGNED_ALIASES.items():
        for alias in aliases:
            lookup[alias] = canonical
    df.columns = [lookup.get(str(c).strip().upper(), str(c).strip().upper()) for c in df.columns]

    required = {"DATE", "PORT_CD", "GROUP", "PREDICTED"}
    missing = required - set(df.columns)
    if missing:
        raise ValueError(
            f"Aligned-forecast file missing required columns: {sorted(missing)}. "
            f"Found: {list(df.columns)[:15]}"
        )

    df = df.dropna(how="all")
    df["DATE"] = _try_parse_dates(df["DATE"])
    df = df.dropna(subset=["DATE"])
    df["DATE_STR"] = df["DATE"].dt.strftime("%Y-%m-%d")
    df["PORT_CD"] = pd.to_numeric(df["PORT_CD"], errors="coerce")
    df["GROUP"] = pd.to_numeric(df["GROUP"], errors="coerce")
    for col in ("PREDICTED", "CI_LOWER", "CI_UPPER"):
        if col in df.columns:
            df[col] = df[col].apply(_safe_float)
    df = df.dropna(subset=["PORT_CD", "GROUP", "PREDICTED"])
    df["PORT_CD"] = df["PORT_CD"].astype(int)
    df["GROUP"] = df["GROUP"].astype(int)

    if "SOURCE" not in df.columns:
        # Infer SOURCE from group: 1,2 = PASSENGER, 3,4 = CARGO
        df["SOURCE"] = df["GROUP"].map(lambda g: "PASSENGER" if g in (1, 2) else "CARGO")

    keep = ["DATE_STR", "PORT_CD", "GROUP", "SOURCE", "PREDICTED"]
    if "CI_LOWER" in df.columns: keep.append("CI_LOWER")
    if "CI_UPPER" in df.columns: keep.append("CI_UPPER")

    print(f"[excel_parser] Parsed aligned forecast: {len(df)} rows, "
          f"{df['PORT_CD'].nunique()} ports, {df['DATE_STR'].nunique()} days")
    return df[keep].reset_index(drop=True)


# ── Events / holidays parser ─────────────────────────────────────────────────

_EVENT_ALIASES: dict[str, list[str]] = {
    # The consolidated master file uses Date_Start / Date_End; legacy files use Date.
    "DATE": ["DATE", "DDATE", "DATE_START", "START_DATE"],
    "DATE_END": ["DATE_END", "END_DATE"],
    "DAY": ["DAY", "DAY_NAME"],
    "DAY_AR": ["DAY_AR", "DAY_NAME_AR"],
    # Master file uses a comma-separated "Countries" cell; legacy used "Country".
    "COUNTRY": ["COUNTRY", "REGION", "COUNTRIES"],
    "COUNTRY_AR": ["COUNTRY_AR", "REGION_AR", "COUNTRIES_AR"],
    "EVENT_TYPE": ["EVENT_TYPE", "TYPE"],
    "EVENT_TYPE_AR": ["EVENT_TYPE_AR", "TYPE_AR"],
    "EVENT_BEHAVIOR": ["EVENT_BEHAVIOR", "BEHAVIOR"],
    "EVENT_BEHAVIOR_AR": ["EVENT_BEHAVIOR_AR", "BEHAVIOR_AR"],
    "EVENT_NAME": ["EVENT_NAME", "NAME"],
    "EVENT_NAME_AR": ["EVENT_NAME_AR", "NAME_AR"],
    "EVENT_CATEGORY": ["EVENT_CATEGORY_NEW", "EVENT_CATEGORY", "CATEGORY"],
    "EVENT_CATEGORY_AR": ["EVENT_CATEGORY_NEW_AR", "EVENT_CATEGORY_AR", "CATEGORY_AR"],
    "PRESSURE_TIER": ["PRESSURE_TIER", "TIER"],
}

# Map the many country spellings/codes onto the vocabulary used by
# PORT_COUNTRY_MAP, otherwise events never link to ports. "ALL"/region-wide rows
# go to the "ME" bucket that every port already includes.
_COUNTRY_NORMALISE: dict[str, str] = {
    "BH": "Bahrain", "BAHRAIN": "Bahrain",
    "QA": "Qatar", "QATAR": "Qatar",
    "KW": "Kuwait", "KUWAIT": "Kuwait",
    "OM": "Oman", "OMAN": "Oman",
    "JO": "Jordan", "JORDAN": "Jordan",
    "IQ": "Iraq", "IRAQ": "Iraq",
    "AE": "UAE", "UAE": "UAE",
    "SA": "KSA", "KSA": "KSA", "SAUDI": "KSA", "SAUDI ARABIA": "KSA",
    "YE": "Yemen", "YEMEN": "Yemen",
    "ME": "ME", "ALL": "ME", "GCC": "ME", "REGION": "ME",
    "\u0627\u0644\u0628\u062d\u0631\u064a\u0646": "Bahrain",
    "\u0642\u0637\u0631": "Qatar",
    "\u0627\u0644\u0643\u0648\u064a\u062a": "Kuwait",
    "\u0639\u0645\u0627\u0646": "Oman",
    "\u0627\u0644\u0623\u0631\u062f\u0646": "Jordan",
    "\u0627\u0644\u0639\u0631\u0627\u0642": "Iraq",
    "\u0627\u0644\u0625\u0645\u0627\u0631\u0627\u062a": "UAE",
    "\u0627\u0644\u0633\u0639\u0648\u062f\u064a\u0629": "KSA",
    "\u0627\u0644\u064a\u0645\u0646": "Yemen",
    "\u0627\u0644\u0634\u0631\u0642 \u0627\u0644\u0623\u0648\u0633\u0637": "ME",
}

_COUNTRY_AR_BY_NORMALIZED: dict[str, str] = {
    "Bahrain": "\u0627\u0644\u0628\u062d\u0631\u064a\u0646",
    "Qatar": "\u0642\u0637\u0631",
    "Kuwait": "\u0627\u0644\u0643\u0648\u064a\u062a",
    "Oman": "\u0639\u0645\u0627\u0646",
    "Jordan": "\u0627\u0644\u0623\u0631\u062f\u0646",
    "Iraq": "\u0627\u0644\u0639\u0631\u0627\u0642",
    "UAE": "\u0627\u0644\u0625\u0645\u0627\u0631\u0627\u062a",
    "KSA": "\u0627\u0644\u0633\u0639\u0648\u062f\u064a\u0629",
    "Yemen": "\u0627\u0644\u064a\u0645\u0646",
    "ME": "\u0627\u0644\u0634\u0631\u0642 \u0627\u0644\u0623\u0648\u0633\u0637",
}

_MAX_EVENT_SPAN_DAYS = 120  # guard against runaway expansion of very long ranges


def _normalise_country(token: str) -> str:
    t = str(token).strip()
    return _COUNTRY_NORMALISE.get(t.upper(), t) if t else ""


def _split_event_list(value: object) -> list[str]:
    """Split comma-separated event cells, accepting Arabic comma too."""
    if value is None or pd.isna(value):
        return []
    raw = str(value).replace("\u060c", ",")
    return [part.strip() for part in raw.split(",") if part.strip()]


def _clean_event_text(value: object) -> str:
    if value is None or pd.isna(value):
        return ""
    text = str(value).strip()
    return "" if text.lower() in {"nan", "none", "nat"} else text


def parse_events(path: Path) -> pd.DataFrame:
    """Parse the regional events / holidays file.

    Supports both layouts:
      * legacy per-row: Date, Day, Country, Event_Type, Event_Name, ...
      * consolidated master (Rasid_MASTER): Date_Start, Date_End, Days, Category,
        Event_Name, Countries, Pressure_Tier, ...

    Multi-country cells ("BH, QA, KW") are exploded into one row per country and
    normalised to the app's country vocabulary; multi-day events are expanded to
    one row per active day so a single event links to every forecast day/port it
    covers. Used by the dashboard to explain *why* a given day is congested.
    """
    suffix = path.suffix.lower()
    if suffix == ".csv":
        for enc in ("utf-8", "utf-8-sig", "cp1256", "latin-1"):
            try:
                df = pd.read_csv(path, encoding=enc)
                break
            except (UnicodeDecodeError, Exception):
                continue
        else:
            raise ValueError("Could not decode the events CSV.")
    else:
        df = pd.read_excel(path, engine="openpyxl")

    lookup: dict[str, str] = {}
    for canonical, aliases in _EVENT_ALIASES.items():
        for alias in aliases:
            lookup[alias] = canonical
    df.columns = [lookup.get(str(c).strip().upper(), str(c).strip().upper()) for c in df.columns]
    # If a file carries both DATE and DATE_START they collapse onto DATE; keep one.
    df = df.loc[:, ~df.columns.duplicated()]

    required = {"DATE", "COUNTRY", "EVENT_NAME"}
    missing = required - set(df.columns)
    if missing:
        raise ValueError(
            f"Events file missing required columns: {sorted(missing)}. "
            f"Found: {list(df.columns)[:15]}"
        )

    df = df.dropna(how="all")
    df["DATE"] = _try_parse_dates(df["DATE"])
    df = df.dropna(subset=["DATE"])

    # Optional end date for multi-day events; default to the start date.
    if "DATE_END" in df.columns:
        end = _try_parse_dates(df["DATE_END"])
        df["DATE_END"] = end.fillna(df["DATE"])
        df.loc[df["DATE_END"] < df["DATE"], "DATE_END"] = df["DATE"]
    else:
        df["DATE_END"] = df["DATE"]

    text_cols = [
        "COUNTRY", "COUNTRY_AR",
        "EVENT_NAME", "EVENT_NAME_AR",
        "EVENT_TYPE", "EVENT_TYPE_AR",
        "EVENT_BEHAVIOR", "EVENT_BEHAVIOR_AR",
        "EVENT_CATEGORY", "EVENT_CATEGORY_AR",
        "DAY", "DAY_AR",
        "PRESSURE_TIER",
    ]
    for col in text_cols:
        if col in df.columns:
            df[col] = df[col].map(_clean_event_text)
    if "EVENT_TYPE" in df.columns:
        df["EVENT_TYPE"] = df["EVENT_TYPE"].map(lambda v: v.title() if v else "")

    # Expand each event to one row per country and active day. The normalised
    # COUNTRY value remains the stable join key used by PORT_COUNTRY_MAP, while
    # *_AR fields are display-only values for the Arabic UI.
    extra_cols = [
        c for c in (
            "COUNTRY_AR",
            "EVENT_NAME_AR",
            "EVENT_TYPE",
            "EVENT_TYPE_AR",
            "EVENT_BEHAVIOR",
            "EVENT_BEHAVIOR_AR",
            "EVENT_CATEGORY",
            "EVENT_CATEGORY_AR",
            "DAY",
            "DAY_AR",
            "PRESSURE_TIER",
        )
        if c in df.columns
    ]
    records: list[dict] = []
    for _, row in df.iterrows():
        event_name = _clean_event_text(row.get("EVENT_NAME"))
        if not event_name:
            continue

        country_tokens = _split_event_list(row.get("COUNTRY"))
        if not country_tokens:
            continue
        country_ar_tokens = _split_event_list(row.get("COUNTRY_AR")) if "COUNTRY_AR" in df.columns else []

        start = row["DATE"]
        end = row["DATE_END"]
        span = (end - start).days
        days = [start] if (span < 0 or span > _MAX_EVENT_SPAN_DAYS) else pd.date_range(start, end, freq="D")

        for country_index, country_token in enumerate(country_tokens):
            country = _normalise_country(country_token)
            if not country:
                continue
            country_ar = (
                country_ar_tokens[country_index]
                if country_index < len(country_ar_tokens)
                else _COUNTRY_AR_BY_NORMALIZED.get(country, "")
            )
            for d in days:
                rec = {
                    "DATE_STR": d.strftime("%Y-%m-%d"),
                    "COUNTRY": country,
                    "EVENT_NAME": event_name,
                }
                for col in extra_cols:
                    if col == "COUNTRY_AR":
                        rec[col] = country_ar
                    else:
                        rec[col] = _clean_event_text(row.get(col))
                records.append(rec)

    keep = ["DATE_STR", "COUNTRY", "EVENT_NAME", *extra_cols]
    out = (
        pd.DataFrame.from_records(records)
        if records else pd.DataFrame(columns=keep)
    )
    out = out.drop_duplicates(subset=["DATE_STR", "COUNTRY", "EVENT_NAME"]).reset_index(drop=True)

    print(f"[excel_parser] Parsed events: {len(out)} rows, "
          f"{out['COUNTRY'].nunique() if len(out) else 0} countries, "
          f"date range {out['DATE_STR'].min() if len(out) else 'n/a'} -> "
          f"{out['DATE_STR'].max() if len(out) else 'n/a'}")
    return out
