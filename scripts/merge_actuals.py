"""Merge last-year actuals (Excel) with the current actuals (CSV) into one
file ready to upload to /admin.

Why merge into one file: the backend's /upload/actuals endpoint replaces the
previously uploaded actuals file each call, so two separate uploads would
overwrite each other. Both inputs share the same 11-column schema, so we
just concat, normalise the date format, and dedupe on (PORT_CD, GROUP, DATE)
keeping the freshest value.

Usage:
    python scripts/merge_actuals.py
    # → writes Actuals_Combined.csv next to the inputs
"""
from __future__ import annotations
import sys, io
from pathlib import Path
import pandas as pd

sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8')

ROOT = Path(__file__).resolve().parent.parent
LAST_YEAR = ROOT / "Last_year_Actuals.xlsx"
CURRENT = ROOT / "table_PORT_VOLUME_DAILY_V2_FULL (2).csv"
OUT = ROOT / "Actuals_Combined.csv"

KEY_COLS = ["PORT_CD", "GROUP", "DATE"]
EXPECTED = [
    "SERIES", "PORT_NAME", "PORT_CD", "GROUP", "SEGMENT",
    "ARRIVAL", "DEPARTURE", "LATITUDE", "LONGITUDE", "DATE", "VOLUME",
]

def load(path: Path, label: str) -> pd.DataFrame:
    if path.suffix.lower() in (".xlsx", ".xls"):
        df = pd.read_excel(path)
    else:
        df = pd.read_csv(path)
    missing = [c for c in EXPECTED if c not in df.columns]
    if missing:
        raise SystemExit(f"{label}: missing columns {missing}")
    df = df[EXPECTED].copy()
    # normalise DATE to ISO YYYY-MM-DD strings, accepting either real datetimes
    # or string formats like "22-Apr-26".
    df["DATE"] = pd.to_datetime(df["DATE"], errors="coerce", dayfirst=True)
    bad = df["DATE"].isna().sum()
    if bad:
        print(f"  ! {label}: dropped {bad} row(s) with unparseable DATE")
        df = df.dropna(subset=["DATE"])
    df["DATE"] = df["DATE"].dt.strftime("%Y-%m-%d")
    # GROUP must be in {1,2,3,4}. Source files occasionally carry typos like
    # "           ." — drop those rather than corrupt the dataset.
    df["GROUP"] = pd.to_numeric(df["GROUP"], errors="coerce")
    bad_g = df["GROUP"].isna() | (~df["GROUP"].isin([1, 2, 3, 4]))
    if bad_g.any():
        print(f"  ! {label}: dropped {bad_g.sum()} row(s) with invalid GROUP")
        df = df[~bad_g].copy()
    df["GROUP"] = df["GROUP"].astype(int)
    return df

print(f"Loading {LAST_YEAR.name} ...")
ly = load(LAST_YEAR, "last-year")
print(f"  rows: {len(ly):,}  date span: {ly['DATE'].min()} → {ly['DATE'].max()}")

print(f"Loading {CURRENT.name} ...")
cur = load(CURRENT, "current")
print(f"  rows: {len(cur):,}  date span: {cur['DATE'].min()} → {cur['DATE'].max()}")

# Tag origin so dedupe keeps the newer source when keys collide.
ly["_origin"] = "last-year"
cur["_origin"] = "current"

combined = pd.concat([ly, cur], ignore_index=True)
before = len(combined)
# If both files cover the same (port, group, date), trust the "current" file.
combined = combined.sort_values(by=["_origin"], key=lambda s: s.map({"last-year": 0, "current": 1}))
combined = combined.drop_duplicates(subset=KEY_COLS, keep="last")
combined = combined.drop(columns="_origin").sort_values(by=["PORT_CD", "GROUP", "DATE"]).reset_index(drop=True)

dupes_dropped = before - len(combined)

print(f"\nCombined: {len(combined):,} rows  (deduped {dupes_dropped})")
print(f"  date span: {combined['DATE'].min()} → {combined['DATE'].max()}")
print(f"  ports: {sorted(combined['PORT_CD'].unique().tolist())}")
print(f"  groups: {sorted(combined['GROUP'].unique().tolist(), key=str)}")

# coverage by year
yrs = combined["DATE"].str.slice(0, 4).value_counts().sort_index()
print("  rows per year:")
for y, n in yrs.items():
    print(f"    {y}: {n:,}")

combined.to_csv(OUT, index=False, encoding="utf-8-sig")
print(f"\nWrote {OUT.name} ({OUT.stat().st_size:,} bytes)")
