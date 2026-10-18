"""Versioned identities for normalized traffic datasets (not raw CSV aliases)."""
VERSION = "1.0.0"
KEYS = {
    "forecast": ("PORT_CD", "GROUP", "DATE_STR", "HOUR"),
    "actuals": ("PORT_CD", "GROUP", "DATE_STR"),
    "aligned": ("PORT_CD", "GROUP", "DATE_STR"),
    "events": ("DATE_STR", "COUNTRY", "EVENT_NAME"),
    "hourly_actuals": ("PORT_CD", "GROUP", "DATE_STR", "HOUR"),
    "anomaly": ("PORT_CD", "GROUP", "DATE_STR"),
}
# Datasets whose producer file is the complete current list rather than an
# increment: records absent from an upload are removed (and archived in
# dataset_revisions), so cancelled or deleted events disappear from dashboards.
SNAPSHOT = {"events"}
