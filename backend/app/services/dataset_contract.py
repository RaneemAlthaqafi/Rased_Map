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
