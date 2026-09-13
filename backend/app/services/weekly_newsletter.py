"""Build data-backed weekly Rased email infographic packages.

The dashboard and the newsletter intentionally use the same data-store
functions.  This module does not maintain a second forecast model and never
fills missing dates with synthetic values.
"""
from __future__ import annotations

import base64
from contextlib import contextmanager
from functools import lru_cache
from dataclasses import asdict, dataclass, field
from datetime import date, datetime, timedelta, timezone
from email.message import EmailMessage
from email.policy import SMTP
from html import escape
from io import BytesIO
import json
import math
import os
from pathlib import Path
from typing import Any, Literal, Protocol
from urllib.parse import urlparse
import zipfile

import arabic_reshaper
from bidi.algorithm import get_display
import numpy as np
from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageFont, ImageOps

class NewsletterDataSource(Protocol):
    def get_forecast_rows(self, **kwargs: Any) -> list[dict]: ...
    def get_hourly_forecast(self, **kwargs: Any) -> list[dict]: ...
    def get_events_for_port(self, **kwargs: Any) -> list[dict]: ...
    def get_ports(self) -> list[Any]: ...


RIYADH_TZ = timezone(timedelta(hours=3))
AR_DAYS = (
    "\u0627\u0644\u0627\u062b\u0646\u064a\u0646",
    "\u0627\u0644\u062b\u0644\u0627\u062b\u0627\u0621",
    "\u0627\u0644\u0623\u0631\u0628\u0639\u0627\u0621",
    "\u0627\u0644\u062e\u0645\u064a\u0633",
    "\u0627\u0644\u062c\u0645\u0639\u0629",
    "\u0627\u0644\u0633\u0628\u062a",
    "\u0627\u0644\u0623\u062d\u062f",
)
AR_MONTHS = (
    "",
    "\u064a\u0646\u0627\u064a\u0631",
    "\u0641\u0628\u0631\u0627\u064a\u0631",
    "\u0645\u0627\u0631\u0633",
    "\u0623\u0628\u0631\u064a\u0644",
    "\u0645\u0627\u064a\u0648",
    "\u064a\u0648\u0646\u064a\u0648",
    "\u064a\u0648\u0644\u064a\u0648",
    "\u0623\u063a\u0633\u0637\u0633",
    "\u0633\u0628\u062a\u0645\u0628\u0631",
    "\u0623\u0643\u062a\u0648\u0628\u0631",
    "\u0646\u0648\u0641\u0645\u0628\u0631",
    "\u062f\u064a\u0633\u0645\u0628\u0631",
)

PORT_NAMES_AR = {
    31: "\u0627\u0644\u0628\u0637\u062d\u0627\u0621",
    35: "\u0627\u0644\u0631\u0642\u0639\u064a",
    41: "\u0633\u0644\u0648\u0649",
    44: "\u0627\u0644\u062e\u0641\u062c\u064a",
    48: "\u0627\u0644\u0631\u0628\u0639 \u0627\u0644\u062e\u0627\u0644\u064a",
    51: "\u062d\u0627\u0644\u0629 \u0639\u0645\u0627\u0631",
    54: "\u0627\u0644\u062f\u0631\u0629",
    66: "\u0627\u0644\u0648\u062f\u064a\u0639\u0629",
    83: "\u062c\u0633\u0631 \u0627\u0644\u0645\u0644\u0643 \u0641\u0647\u062f",
    90: "\u062c\u062f\u064a\u062f\u0629 \u0639\u0631\u0639\u0631",
    95: "\u0627\u0644\u062d\u062f\u064a\u062b\u0629",
}


@dataclass(frozen=True)
class GroupDefinition:
    group: int
    key: str
    title_ar: str
    flow_ar: str
    movement_ar: str
    hourly_unit_ar: str
    daily_unit_ar: str


GROUPS = (
    GroupDefinition(
        1,
        "passenger_arrivals",
        "\u0642\u062f\u0648\u0645 \u0627\u0644\u0645\u0633\u0627\u0641\u0631\u064a\u0646",
        "\u0645\u0633\u0627\u0641\u0631\u064a\u0646",
        "\u0642\u062f\u0648\u0645",
        "\u0645\u0633\u0627\u0641\u0631 \u0641\u064a \u0627\u0644\u0633\u0627\u0639\u0629",
        "\u0645\u0633\u0627\u0641\u0631 \u0641\u064a \u0627\u0644\u064a\u0648\u0645",
    ),
    GroupDefinition(
        2,
        "passenger_departures",
        "\u0645\u063a\u0627\u062f\u0631\u0629 \u0627\u0644\u0645\u0633\u0627\u0641\u0631\u064a\u0646",
        "\u0645\u0633\u0627\u0641\u0631\u064a\u0646",
        "\u0645\u063a\u0627\u062f\u0631\u0629",
        "\u0645\u0633\u0627\u0641\u0631 \u0641\u064a \u0627\u0644\u0633\u0627\u0639\u0629",
        "\u0645\u0633\u0627\u0641\u0631 \u0641\u064a \u0627\u0644\u064a\u0648\u0645",
    ),
    GroupDefinition(
        3,
        "cargo_inbound",
        "\u0627\u0644\u0634\u0627\u062d\u0646\u0627\u062a \u0627\u0644\u0648\u0627\u0631\u062f\u0629",
        "\u0634\u0627\u062d\u0646\u0627\u062a",
        "\u0648\u0627\u0631\u062f",
        "\u0634\u0627\u062d\u0646\u0629 \u0641\u064a \u0627\u0644\u0633\u0627\u0639\u0629",
        "\u0634\u0627\u062d\u0646\u0629 \u0641\u064a \u0627\u0644\u064a\u0648\u0645",
    ),
    GroupDefinition(
        4,
        "cargo_outbound",
        "\u0627\u0644\u0634\u0627\u062d\u0646\u0627\u062a \u0627\u0644\u0635\u0627\u062f\u0631\u0629",
        "\u0634\u0627\u062d\u0646\u0627\u062a",
        "\u0635\u0627\u062f\u0631",
        "\u0634\u0627\u062d\u0646\u0629 \u0641\u064a \u0627\u0644\u0633\u0627\u0639\u0629",
        "\u0634\u0627\u062d\u0646\u0629 \u0641\u064a \u0627\u0644\u064a\u0648\u0645",
    ),
)


@dataclass
class WeeklyPoint:
    date: str
    day_ar: str
    value: float | None


@dataclass
class PeakWindow:
    date: str
    day_ar: str
    value: float
    hour: int | None = None


@dataclass
class NewsletterSection:
    group: int
    key: str
    title_ar: str
    flow_ar: str
    movement_ar: str
    unit_ar: str
    chart_basis: Literal["hourly_max", "daily_total", "unavailable"]
    points: list[WeeklyPoint]
    peaks: list[PeakWindow]
    coverage_days: int
    quality: Literal["complete", "partial", "unavailable"]
    warnings: list[str] = field(default_factory=list)


@dataclass
class NewsletterEvent:
    date: str
    day_ar: str
    name: str


@dataclass
class WeeklyNewsletter:
    port_cd: int
    port_name: str
    week_start: str
    week_end: str
    week_label_ar: str
    generated_at: str
    sections: list[NewsletterSection]
    events: list[NewsletterEvent]
    alt_text_ar: str

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


def _parse_week_start(value: str | None, *, today: date | None = None) -> date:
    if value:
        try:
            parsed = date.fromisoformat(value)
        except ValueError as exc:
            raise ValueError("week_start must use YYYY-MM-DD") from exc
        if parsed.weekday() != 6:
            raise ValueError("week_start must be a Sunday")
        return parsed
    current = today or datetime.now(RIYADH_TZ).date()
    # Python weekday: Monday=0, Sunday=6. Use the next/current Sunday.
    return current + timedelta(days=(6 - current.weekday()) % 7)


def _week_label(start: date, end: date) -> str:
    if start.year == end.year and start.month == end.month:
        return (
            f"\u0645\u0646 {start.day} \u0625\u0644\u0649 {end.day} "
            f"{AR_MONTHS[start.month]} {start.year}"
        )
    if start.year == end.year:
        return (
            f"\u0645\u0646 {start.day} {AR_MONTHS[start.month]} \u0625\u0644\u0649 "
            f"{end.day} {AR_MONTHS[end.month]} {end.year}"
        )
    return (
        f"\u0645\u0646 {start.day} {AR_MONTHS[start.month]} {start.year} \u0625\u0644\u0649 "
        f"{end.day} {AR_MONTHS[end.month]} {end.year}"
    )


def _port_name(port_cd: int, source: NewsletterDataSource) -> str:
    if port_cd in PORT_NAMES_AR:
        return PORT_NAMES_AR[port_cd]
    port = next((item for item in source.get_ports() if item.port_cd == port_cd), None)
    return str(port.port_name if port and port.port_name else port_cd)


def _finite_nonnegative(value: object) -> float | None:
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    if not math.isfinite(number) or number < 0:
        return None
    return number


def _distinct_peak_windows(
    rows: list[tuple[int, date, int | None, float]],
    *,
    minimum_separation_hours: int = 3,
    limit: int = 3,
) -> list[PeakWindow]:
    selected: list[tuple[int, date, int | None, float]] = []
    for candidate in sorted(rows, key=lambda item: (-item[3], item[0])):
        position = candidate[0]
        if all(abs(position - existing[0]) >= minimum_separation_hours for existing in selected):
            selected.append(candidate)
        if len(selected) >= limit:
            break
    return [
        PeakWindow(
            date=day.isoformat(),
            day_ar=AR_DAYS[day.weekday()],
            hour=hour,
            value=round(value, 2),
        )
        for _, day, hour, value in selected
    ]


def _section_for_port(
    port_cd: int,
    definition: GroupDefinition,
    week: list[date],
    source: NewsletterDataSource,
) -> NewsletterSection:
    first, last = week[0].isoformat(), week[-1].isoformat()
    daily_rows = source.get_forecast_rows(
        port_cd=port_cd,
        group=definition.group,
        date_from=first,
        date_to=last,
    )
    daily_by_date = {
        str(row.get("date")): _finite_nonnegative(row.get("predicted"))
        for row in daily_rows
        if int(row.get("group") or 0) == definition.group
    }

    hourly_by_date: dict[str, list[tuple[int, float]]] = {}
    consistency_warnings: list[str] = []
    for day in week:
        date_key = day.isoformat()
        clean: list[tuple[int, float]] = []
        for row in source.get_hourly_forecast(
            port_cd=port_cd,
            group=definition.group,
            date=date_key,
        ):
            value = _finite_nonnegative(row.get("predicted"))
            try:
                hour = int(row.get("hour"))
            except (TypeError, ValueError):
                continue
            if value is not None and 0 <= hour <= 23:
                clean.append((hour, value))
        if clean:
            hourly_by_date[date_key] = sorted(clean)
            daily_value = daily_by_date.get(date_key)
            hourly_sum = sum(value for _, value in clean)
            if daily_value and abs(hourly_sum - daily_value) / max(daily_value, 1.0) > 0.08:
                consistency_warnings.append(
                    f"hourly/daily mismatch for group {definition.group} on {date_key}"
                )

    points: list[WeeklyPoint] = []
    peak_candidates: list[tuple[int, date, int | None, float]] = []
    daily_coverage = sum(value is not None for value in daily_by_date.values())
    hourly_coverage = len(hourly_by_date)
    use_hourly = hourly_coverage > 0 and hourly_coverage >= daily_coverage
    if use_hourly:
        for day_index, day in enumerate(week):
            rows = hourly_by_date.get(day.isoformat(), [])
            value = max((item[1] for item in rows), default=None)
            points.append(WeeklyPoint(day.isoformat(), AR_DAYS[day.weekday()], value))
            for hour, predicted in rows:
                peak_candidates.append((day_index * 24 + hour, day, hour, predicted))
        chart_basis: Literal["hourly_max", "daily_total", "unavailable"] = "hourly_max"
        unit = definition.hourly_unit_ar
        coverage = hourly_coverage
        peaks = _distinct_peak_windows(peak_candidates)
    else:
        for day_index, day in enumerate(week):
            value = daily_by_date.get(day.isoformat())
            points.append(WeeklyPoint(day.isoformat(), AR_DAYS[day.weekday()], value))
            if value is not None:
                # A full day is 24 hours apart from the next daily point.
                peak_candidates.append((day_index * 24, day, None, value))
        chart_basis = "daily_total" if peak_candidates else "unavailable"
        unit = definition.daily_unit_ar
        coverage = sum(point.value is not None for point in points)
        peaks = _distinct_peak_windows(peak_candidates, minimum_separation_hours=12)

    warnings = list(dict.fromkeys(consistency_warnings))
    if coverage < 7:
        warnings.append(f"forecast coverage is {coverage}/7 days for group {definition.group}")
    quality: Literal["complete", "partial", "unavailable"]
    if coverage == 7:
        quality = "complete"
    elif coverage:
        quality = "partial"
    else:
        quality = "unavailable"

    return NewsletterSection(
        group=definition.group,
        key=definition.key,
        title_ar=definition.title_ar,
        flow_ar=definition.flow_ar,
        movement_ar=definition.movement_ar,
        unit_ar=unit,
        chart_basis=chart_basis,
        points=points,
        peaks=peaks,
        coverage_days=coverage,
        quality=quality,
        warnings=warnings,
    )


def _events(port_cd: int, start: date, end: date, source: NewsletterDataSource) -> list[NewsletterEvent]:
    rows = source.get_events_for_port(
        port_cd=port_cd,
        date_from=start.isoformat(),
        date_to=end.isoformat(),
    )
    seen: set[tuple[str, str]] = set()
    result: list[NewsletterEvent] = []
    for row in rows:
        date_value = str(row.get("date") or "")
        try:
            day = date.fromisoformat(date_value)
        except ValueError:
            continue
        name = " ".join(str(row.get("name_ar") or row.get("name") or "").split())
        if not name or (date_value, name) in seen:
            continue
        seen.add((date_value, name))
        result.append(NewsletterEvent(date_value, AR_DAYS[day.weekday()], name))
    return sorted(result, key=lambda item: (item.date, item.name))


def _alt_text(port_name: str, week_label: str, sections: list[NewsletterSection], events: list[NewsletterEvent]) -> str:
    parts = [
        f"\u0631\u0627\u0635\u062f\u060c {port_name}\u060c {week_label}.",
    ]
    for section in sections:
        if section.peaks:
            peak = section.peaks[0]
            when = f"{peak.day_ar} {peak.hour:02d}:00" if peak.hour is not None else peak.day_ar
            parts.append(
                f"{section.title_ar}: \u0623\u0639\u0644\u0649 \u062d\u0631\u0643\u0629 {when}\u060c "
                f"{_format_value(peak.value)} {section.unit_ar}."
            )
        else:
            parts.append(f"{section.title_ar}: \u0627\u0644\u0628\u064a\u0627\u0646\u0627\u062a \u063a\u064a\u0631 \u0645\u062a\u0648\u0641\u0631\u0629.")
    parts.append(f"\u0639\u062f\u062f \u0627\u0644\u0623\u062d\u062f\u0627\u062b: {len(events)}.")
    return " ".join(parts)


def build_weekly_newsletter(
    *,
    port_cd: int,
    week_start: str | None = None,
    today: date | None = None,
    data_source: NewsletterDataSource | None = None,
) -> WeeklyNewsletter:
    if data_source is None:
        from . import data_store
        data_source = data_store
    start = _parse_week_start(week_start, today=today)
    week = [start + timedelta(days=offset) for offset in range(7)]
    end = week[-1]
    sections = [_section_for_port(port_cd, definition, week, data_source) for definition in GROUPS]
    events = _events(port_cd, start, end, data_source)
    port_name = _port_name(port_cd, data_source)
    week_label = _week_label(start, end)
    return WeeklyNewsletter(
        port_cd=port_cd,
        port_name=port_name,
        week_start=start.isoformat(),
        week_end=end.isoformat(),
        week_label_ar=week_label,
        generated_at=datetime.now(RIYADH_TZ).isoformat(timespec="seconds"),
        sections=sections,
        events=events,
        alt_text_ar=_alt_text(port_name, week_label, sections, events),
    )


COLORS = {
    "background": "#EFE2C8",
    "ink": "#102A3A",
    "teal": "#007C8A",
    "green": "#1F4D3A",
    "olive": "#8D9968",
    "gold": "#C7964A",
    "orange": "#E96F1D",
    "red": "#D93F3C",
    "white": "#FFFFFF",
    # Derived tones: secondary text, chart grid, warm tint, forecast area fill
    # and the photo overlay. Forecast orange and severe-peak red keep their
    # semantic meaning from the dashboard.
    "muted": "#5B6E62",
    "grid": "#E1D8C2",
    "soft": "#F6EEDA",
    "area": "#FCEEE4",
    "overlay": "#052E37",
    "photo_fallback": "#0B5963",
    "peak_guide": "#F3D4D1",
}

# Rased platform theme tokens (frontend/src/app/globals.css and
# frontend/src/features/rased/components/charts/chartTheme.ts). They are used
# for the dark hero header only; the beige body and the semantic chart colours
# above stay unchanged.
THEME = {
    "deep": "#04252A",
    "deep_mid": "#06444B",
    "teal": "#007C8A",
    "turquoise": "#4FBBBD",
    "gold": "#FABB33",
    "text": "#F4F7FD",
    "text_secondary": "#D0DAE8",
    "text_teal": "#BFDFE3",
    # Warm sky tone sampled from the hero scene; used by the header scrim.
    "sky": "#D9BC98",
}

# Poster coordinate system. Both exports draw the same layout pass in these
# units: the PNG is rasterised at exactly POSTER_WIDTH x POSTER_HEIGHT and the
# SVG uses the same width, height and viewBox.
POSTER_WIDTH = 1097
POSTER_HEIGHT = 2031
POSTER_MARGIN = 52
CONTENT_LEFT = POSTER_MARGIN
CONTENT_RIGHT = POSTER_WIDTH - POSTER_MARGIN
CONTENT_WIDTH = CONTENT_RIGHT - CONTENT_LEFT
COLUMN_GUTTER = 25
COLUMN_WIDTH = (CONTENT_WIDTH - COLUMN_GUTTER) // 2
RIGHT_COLUMN_X = CONTENT_RIGHT - COLUMN_WIDTH
LEFT_COLUMN_X = CONTENT_LEFT

HEADER_HEIGHT = 360
BAND_HEIGHT = 72
PANEL_HEIGHT = 484
# (photo band top, panel top) for the passenger row and the cargo row.
MOVEMENT_ROWS = ((382, 470), (976, 1064))
EVENTS_TOP = 1568
EVENTS_ROWS_TOP = 86
EVENT_ROW_HEIGHT = 70
EVENTS_BOTTOM_PAD = 10
EVENTS_EMPTY_HEIGHT = 150
FOOTER_GAP = 18
FOOTER_HEIGHT = 46

# Hero header geometry. The header is a full-bleed cinematic scene: a
# Firefly-rendered Saudi inspection canopy with a truck and a passenger car
# fills the whole band, and a soft sky scrim clears the top for the brand,
# the headline and the reporting week.
HERO_BOX = (0, 0, POSTER_WIDTH, HEADER_HEIGHT)  # x, y, width, height of the scene
LOGO_HEIGHT = 66
LOGO_RIGHT = CONTENT_RIGHT - 14
LOGO_TOP = 26
WEEK_PLATE_WIDTH = 250  # minimum; the plate widens to fit the week label
WEEK_PLATE_TOP = 28
# Warm glow baked behind the brand block so the headline sits on calm space.
HERO_GLOW_CENTER = (884, 108)
HERO_GLOW_SIGMA = (256, 122)
HERO_GLOW_ALPHA = 0.82
HERO_GLOW_COLOR = "#F6E8CC"
# The single header gradient acts as a sky scrim: warm sky at the very top
# dissolving to fully transparent before mid-scene, so the text sits on calm
# negative space while the scene below stays crisp.
HERO_GRADIENT_LINE = (0.0, 0.0, 0.0, 224.0)  # x1, y1, x2, y2
HERO_GRADIENT_STOPS = (
    (0.00, THEME["sky"], 0.92),
    (0.42, THEME["sky"], 0.52),
    (1.00, THEME["sky"], 0.00),
)
# Contextual photo bands darken toward the right so their titles stay legible.
BAND_SHADE_START = 0.40
BAND_SHADE_DEPTH = 0.45
BAND_TONE = 0.08
# Soft elevation shared by every card: (blur radius, vertical offset, opacity).
CARD_SHADOW = (16.0, 6.0, 0.11)
PILL_SHADOW = (12.0, 4.0, 0.16)

# Fixed-canvas events capacity. Two readable columns hold eight events; busier
# weeks switch to three compact columns. Anything beyond that is reported as a
# capacity conflict instead of being clipped or shrunk below poster sizes.
EVENT_ROWS = 4
EVENT_STANDARD_COLUMNS = 2
EVENT_COMPACT_COLUMNS = 3
EVENT_CAPACITY = EVENT_ROWS * EVENT_COMPACT_COLUMNS
# Tallest possible events card (full four rows); the card itself hugs the
# actual number of rows and the call-to-action pill follows it.
EVENTS_MAX_HEIGHT = EVENTS_ROWS_TOP + EVENT_ROWS * EVENT_ROW_HEIGHT + EVENTS_BOTTOM_PAD

# Organic but controlled corner signature shared by every panel:
# (top-left, top-right, bottom-right, bottom-left).
PANEL_RADII = (14.0, 32.0, 14.0, 32.0)
HERO_RADII = (0.0, 0.0, 0.0, 0.0)
PILL_RADII = (14.0, 14.0, 14.0, 14.0)
BAR_RADII = (2.5, 2.5, 2.5, 2.5)

Radii = tuple[float, float, float, float]
GradientStops = tuple[tuple[float, str, float], ...]

_NEWSLETTER_ASSET_DIR = Path(__file__).resolve().parents[1] / "assets" / "newsletter"
_PASSENGER_HERO = _NEWSLETTER_ASSET_DIR / "passenger-hero.png"
_CARGO_HERO = _NEWSLETTER_ASSET_DIR / "cargo-hero.png"
_RASED_HERO = _NEWSLETTER_ASSET_DIR / "rased-weekly-hero.png"
_RASED_LOGO = _NEWSLETTER_ASSET_DIR / "rased-logo.png"
# Shallow contextual bands: which source photo and which vertical slice.
_BAND_SOURCES = {
    "passenger": (_PASSENGER_HERO, (0.5, 0.76)),
    "cargo": (_CARGO_HERO, (0.5, 0.48)),
}
_BITMAP_SUPERSAMPLE = 2

# Thmanyah Sans is the platform typeface (frontend/src/app/fonts.ts). The
# backend keeps project-owned copies: the WOFF2 files are embedded in the SVG
# and the OTF conversions (fontTools, offline, same outlines) feed Pillow.
_FONT_DIR = Path(__file__).resolve().parents[1] / "assets" / "fonts"
_THMANYAH_DIR = _FONT_DIR / "thmanyah"
THMANYAH_FAMILY = "Thmanyah Sans"
THMANYAH_WEIGHTS = {
    400: ("ThmanyahSans-Regular.otf", "thmanyahsans-Regular.woff2"),
    500: ("ThmanyahSans-Medium.otf", "thmanyahsans-Medium.woff2"),
    700: ("ThmanyahSans-Bold.otf", "thmanyahsans-Bold.woff2"),
    900: ("ThmanyahSans-Black.otf", "thmanyahsans-Black.woff2"),
}
_FONT_REGULAR = _THMANYAH_DIR / THMANYAH_WEIGHTS[400][0]
_FONT_BOLD = _THMANYAH_DIR / THMANYAH_WEIGHTS[700][0]

# Thmanyah Sans maps isolated letters to their base code points (no FExx
# isolated presentation forms) and ships empty glyphs for the lam-alef
# ligature code points, so the reshaper keeps isolated letters unshaped and
# emits lam + alef as separate contextual forms.
_RESHAPER = arabic_reshaper.ArabicReshaper({
    "use_unshaped_instead_of_isolated": True,
    "support_ligatures": False,
})


class PosterCapacityError(ValueError):
    """The fixed poster canvas cannot show every event at a readable size."""


def _resolve_weight(weight: int | None, bold: bool) -> int:
    requested = weight if weight is not None else (700 if bold else 400)
    return min(THMANYAH_WEIGHTS, key=lambda candidate: (abs(candidate - requested), candidate))


def _font_path(weight: int) -> Path:
    return _THMANYAH_DIR / THMANYAH_WEIGHTS[weight][0]


@lru_cache(maxsize=1)
def _svg_font_faces() -> str:
    rules = []
    for weight, (_, woff2_name) in THMANYAH_WEIGHTS.items():
        path = _THMANYAH_DIR / woff2_name
        if not path.is_file():
            continue
        encoded = base64.b64encode(path.read_bytes()).decode("ascii")
        rules.append(
            f'@font-face{{font-family:"{THMANYAH_FAMILY}";font-style:normal;font-weight:{weight};'
            f'src:url(data:font/woff2;base64,{encoded}) format("woff2")}}'
        )
    return "".join(rules)


def _wrap_event_name(value: str, *, max_chars: int = 30, max_lines: int = 2) -> list[str]:
    words = " ".join(value.split()).split(" ")
    if not words or words == [""]:
        return [""]
    lines: list[str] = []
    current = ""
    truncated = False
    for word_index, word in enumerate(words):
        chunks = [word[index:index + max_chars] for index in range(0, len(word), max_chars)] or [""]
        for chunk_index, chunk in enumerate(chunks):
            candidate = f"{current} {chunk}".strip()
            if len(candidate) <= max_chars:
                current = candidate
                continue
            if current:
                lines.append(current)
            current = chunk
            if len(lines) >= max_lines:
                truncated = True
                break
        if truncated:
            break
        if word_index < len(words) - 1 and len(lines) >= max_lines - 1 and current:
            remaining = " ".join(words[word_index + 1:])
            if len(f"{current} {remaining}") > max_chars:
                truncated = True
                break
    if current and len(lines) < max_lines:
        lines.append(current)
    lines = lines[:max_lines]
    if truncated and lines:
        lines[-1] = lines[-1].rstrip(".")[: max_chars - 3].rstrip() + "..."
    return lines or [""]


def _event_display_name(value: str) -> str:
    # The bundled Arabic font does not include every editorial punctuation
    # glyph. Keep the API/JSON value untouched and only normalize punctuation
    # in the rendered image to avoid tofu squares.
    normalized = str(value).translate({
        ord("\u2013"): "-",
        ord("\u2014"): "-",
        ord("\xb7"): "-",
        ord("\u2022"): "-",
        ord("\u2026"): "...",
        ord("\u0671"): "\u0627",
        ord("("): " ",
        ord(")"): " ",
    })
    return " ".join(normalized.split())


def _visible_events(events: list[NewsletterEvent]) -> tuple[list[NewsletterEvent], int]:
    # Weekly messages are intended to stand on their own. Do not silently omit
    # relevant events when a busy week contains more than a fixed card limit.
    return events, 0


def _event_columns(digest: WeeklyNewsletter, *, expand_events: bool = False) -> int:
    """Return the events grid column count or report a capacity conflict."""
    count = len(digest.events)
    if count > EVENT_CAPACITY and not expand_events:
        raise PosterCapacityError(
            f"weekly poster capacity exceeded: {count} events for port {digest.port_cd} "
            f"week {digest.week_start} but the {POSTER_WIDTH}x{POSTER_HEIGHT} poster "
            f"fits at most {EVENT_CAPACITY} readable events"
        )
    if count <= EVENT_ROWS * EVENT_STANDARD_COLUMNS:
        return EVENT_STANDARD_COLUMNS
    return EVENT_COMPACT_COLUMNS


def _format_value(value: float) -> str:
    rounded = round(value)
    if abs(value - rounded) < 0.05:
        return f"{rounded:,}"
    return f"{value:,.1f}"


def _nice_scale_max(maximum: float) -> float:
    if maximum <= 0:
        return 1.0
    target = maximum * 1.1
    magnitude = 10 ** math.floor(math.log10(target))
    normalized = target / magnitude
    for step in (1, 2, 4, 5, 8, 10):
        if normalized <= step:
            return float(step * magnitude)
    return float(10 * magnitude)


def _chart_geometry(section: NewsletterSection, *, x: float, y: float, width: float, height: float):
    values = [point.value for point in section.points if point.value is not None]
    maximum = max(values, default=0.0)
    scale_max = _nice_scale_max(maximum)
    points: list[tuple[float, float] | None] = []
    count = max(1, len(section.points) - 1)
    for index, point in enumerate(section.points):
        px = x + width - (index / count) * width
        if point.value is None:
            points.append(None)
        else:
            py = y + height - (point.value / scale_max) * height
            points.append((px, py))
    return points, maximum, scale_max


def _flow_visual_title(section: NewsletterSection) -> str:
    noun = "\u0627\u0644\u0645\u0633\u0627\u0641\u0631\u064a\u0646" if section.group in {1, 2} else "\u0627\u0644\u0634\u0627\u062d\u0646\u0627\u062a"
    return f"\u062d\u0631\u0643\u0629 {noun} \u062e\u0644\u0627\u0644 \u0627\u0644\u0623\u0633\u0628\u0648\u0639"


def _concise_unit(section: NewsletterSection) -> str:
    noun = "\u0645\u0633\u0627\u0641\u0631" if section.group in {1, 2} else "\u0634\u0627\u062d\u0646\u0629"
    period = "\u0627\u0644\u064a\u0648\u0645" if section.chart_basis == "daily_total" else "\u0627\u0644\u0633\u0627\u0639\u0629"
    # Keep the unit fully Arabic. The slash is rendered as a missing-glyph box
    # by the bundled Arabic font in the PNG export path.
    return f"{noun} \u0641\u064a {period}"


def _chart_context_label(section: NewsletterSection) -> str:
    if section.chart_basis == "daily_total":
        return "\u0625\u062c\u0645\u0627\u0644\u064a \u0627\u0644\u062d\u0631\u0643\u0629 \u0627\u0644\u0645\u062a\u0648\u0642\u0639\u0629 \u0644\u0643\u0644 \u064a\u0648\u0645"
    return "\u0623\u0639\u0644\u0649 \u062d\u0631\u0643\u0629 \u0645\u062a\u0648\u0642\u0639\u0629 \u0641\u064a \u0633\u0627\u0639\u0629 \u0648\u0627\u062d\u062f\u0629 \u0644\u0643\u0644 \u064a\u0648\u0645"


def _chart_metric_title(section: NewsletterSection) -> str:
    if section.chart_basis == "daily_total":
        return "\u0627\u0644\u0625\u062c\u0645\u0627\u0644\u064a \u0627\u0644\u064a\u0648\u0645\u064a \u0627\u0644\u0645\u062a\u0648\u0642\u0639"
    return "\u0627\u0644\u0630\u0631\u0648\u0629 \u0627\u0644\u064a\u0648\u0645\u064a\u0629 \u0627\u0644\u0645\u062a\u0648\u0642\u0639\u0629"


def _coverage_label(section: NewsletterSection) -> str:
    return (
        f"\u0627\u0644\u0628\u064a\u0627\u0646\u0627\u062a \u0627\u0644\u0645\u062a\u0627\u062d\u0629: "
        f"{section.coverage_days} \u0645\u0646 7 \u0623\u064a\u0627\u0645"
    )


def _week_lines(label: str) -> tuple[str, str]:
    marker = " \u0625\u0644\u0649 "
    if marker in label:
        first, second = label.split(marker, 1)
        return first, f"\u0625\u0644\u0649 {second}"
    return label, ""


def _week_display_lines(label: str, *, single_line_limit: int = 24) -> list[str]:
    if len(label) <= single_line_limit:
        return [label]
    return [line for line in _week_lines(label) if line]


HEADLINE_SIZE = 56
HEADLINE_MIN_SIZE = 40


@lru_cache(maxsize=64)
def _text_width(value: str, size: int, weight: int) -> float:
    """Measure shaped Arabic text with the poster font (same metrics in both exports)."""
    font = ImageFont.truetype(str(_font_path(_resolve_weight(weight, False))), size)
    return float(font.getlength(_shape_ar(value)))


def _fit_text_size(value: str, max_width: float, *, size: int, minimum: int, weight: int) -> int:
    """Step the font size down only when the text would not fit ``max_width``."""
    fitted = size
    while fitted > minimum and _text_width(value, fitted, weight) > max_width:
        fitted -= 2
    return fitted


def _peak_when(peak: PeakWindow) -> str:
    return f"{peak.day_ar}\u060c {peak.hour:02d}:00" if peak.hour is not None else peak.day_ar


def _peak_value_label(peak: PeakWindow) -> str:
    if peak.hour is not None:
        return f"{peak.hour:02d}:00 - {_format_value(peak.value)}"
    return _format_value(peak.value)


def _prepare_hero(path: Path) -> Image.Image | None:
    """Fit the cinematic scene across the whole header, anchored to its floor.

    A soft warm glow is baked behind the brand block (top right) so the
    subtitle and the large port headline sit on calm negative space in both
    exports without adding a second gradient element.
    """
    if not path.is_file():
        return None
    width, height = HERO_BOX[2] * _BITMAP_SUPERSAMPLE, HERO_BOX[3] * _BITMAP_SUPERSAMPLE
    with Image.open(path) as source:
        fitted = ImageOps.fit(
            source.convert("RGB"),
            (width, height),
            method=Image.Resampling.LANCZOS,
            centering=(0.5, 1.0),
        )
    # Single-channel Gaussian mask + paste keeps peak memory low: the glow is
    # composited without any three-channel float buffers.
    scale = float(_BITMAP_SUPERSAMPLE)
    cx, cy = HERO_GLOW_CENTER[0] * scale, HERO_GLOW_CENTER[1] * scale
    sx, sy = HERO_GLOW_SIGMA[0] * scale, HERO_GLOW_SIGMA[1] * scale
    xs = (np.arange(width, dtype=np.float32) - cx) / sx
    ys = (np.arange(height, dtype=np.float32) - cy) / sy
    alpha = HERO_GLOW_ALPHA * np.exp(-0.5 * (xs[None, :] ** 2 + ys[:, None] ** 2))
    mask = Image.fromarray((alpha * 255.0).round().astype(np.uint8), "L")
    fitted.paste(HERO_GLOW_COLOR, (0, 0), mask)
    return fitted.convert("RGBA")


def _prepare_band(path: Path, centering: tuple[float, float]) -> Image.Image | None:
    """Fit a contextual photo band and shade its right side beneath the title."""
    if not path.is_file():
        return None
    size = (CONTENT_WIDTH * _BITMAP_SUPERSAMPLE, BAND_HEIGHT * _BITMAP_SUPERSAMPLE)
    with Image.open(path) as source:
        fitted = ImageOps.fit(
            source.convert("RGB"),
            size,
            method=Image.Resampling.LANCZOS,
            centering=centering,
        )
    toned = Image.blend(fitted, Image.new("RGB", size, THEME["deep"]), BAND_TONE)
    xs = np.linspace(0.0, 1.0, size[0], dtype=np.float32)
    ramp = np.clip((xs - BAND_SHADE_START) / (1.0 - BAND_SHADE_START), 0.0, 1.0)
    factor = 1.0 - BAND_SHADE_DEPTH * (3 * ramp**2 - 2 * ramp**3)
    pixels = np.asarray(toned, dtype=np.float32) * factor[None, :, None]
    return Image.fromarray(pixels.round().clip(0, 255).astype(np.uint8), "RGB")


def _prepare_logo(path: Path) -> Image.Image | None:
    if not path.is_file():
        return None
    with Image.open(path) as source:
        logo = source.convert("RGBA")
        ratio = logo.width / logo.height
        size = (round(LOGO_HEIGHT * ratio * _BITMAP_SUPERSAMPLE), LOGO_HEIGHT * _BITMAP_SUPERSAMPLE)
        return logo.resize(size, Image.Resampling.LANCZOS)


def _logo_box(size: tuple[int, int]) -> tuple[float, float, float, float]:
    width = size[0] / _BITMAP_SUPERSAMPLE
    return LOGO_RIGHT - width, LOGO_TOP, width, LOGO_HEIGHT


def _asset_signature() -> tuple[tuple[str, int | None], ...]:
    return tuple(
        (str(path), path.stat().st_mtime_ns if path.is_file() else None)
        for path in (_PASSENGER_HERO, _CARGO_HERO, _RASED_HERO, _RASED_LOGO)
    )


@lru_cache(maxsize=2)
def _cached_bitmaps(signature: tuple[tuple[str, int | None], ...]) -> dict[str, Image.Image]:
    bitmaps: dict[str, Image.Image] = {}
    for key, (path, centering) in _BAND_SOURCES.items():
        band = _prepare_band(path, centering)
        if band is not None:
            bitmaps[key] = band
    hero = _prepare_hero(_RASED_HERO)
    if hero is not None:
        bitmaps["hero"] = hero
    logo = _prepare_logo(_RASED_LOGO)
    if logo is not None:
        bitmaps["logo"] = logo
    return bitmaps


@lru_cache(maxsize=2)
def _cached_hrefs(signature: tuple[tuple[str, int | None], ...]) -> dict[str, str]:
    hrefs: dict[str, str] = {}
    for key, bitmap in _cached_bitmaps(signature).items():
        buffer = BytesIO()
        bitmap.save(buffer, format="PNG", optimize=True)
        hrefs[key] = "data:image/png;base64," + base64.b64encode(buffer.getvalue()).decode("ascii")
    return hrefs


def _poster_bitmaps() -> dict[str, Image.Image]:
    """Prepare every bitmap once; the same pixels feed the PNG and the SVG."""
    return _cached_bitmaps(_asset_signature())


def _poster_hrefs() -> dict[str, str]:
    return _cached_hrefs(_asset_signature())


def _hex_rgb(color: str) -> tuple[int, int, int]:
    value = color.lstrip("#")
    return int(value[0:2], 16), int(value[2:4], 16), int(value[4:6], 16)


def _rounded_path(x: float, y: float, w: float, h: float, radii: Radii) -> str:
    tl, tr, br, bl = radii
    return (
        f"M{x + tl:.1f},{y:.1f} H{x + w - tr:.1f} "
        f"A{tr:.1f},{tr:.1f} 0 0 1 {x + w:.1f},{y + tr:.1f} V{y + h - br:.1f} "
        f"A{br:.1f},{br:.1f} 0 0 1 {x + w - br:.1f},{y + h:.1f} H{x + bl:.1f} "
        f"A{bl:.1f},{bl:.1f} 0 0 1 {x:.1f},{y + h - bl:.1f} V{y + tl:.1f} "
        f"A{tl:.1f},{tl:.1f} 0 0 1 {x + tl:.1f},{y:.1f} Z"
    )


def _arc_path(cx: float, cy: float, r: float, start_deg: float, end_deg: float) -> str:
    start = math.radians(start_deg)
    end = math.radians(end_deg)
    large = 1 if (end_deg - start_deg) % 360 > 180 else 0
    return (
        f"M{cx + r * math.cos(start):.1f},{cy + r * math.sin(start):.1f} "
        f"A{r:.1f},{r:.1f} 0 {large} 1 {cx + r * math.cos(end):.1f},{cy + r * math.sin(end):.1f}"
    )


class _SvgSurface:
    """Serialise the poster layout as editable SVG with named layers."""

    def __init__(self, digest: WeeklyNewsletter, bitmaps: dict[str, Image.Image], hrefs: dict[str, str], *, height: int = POSTER_HEIGHT) -> None:
        self._clip_count = 0
        self._filters: set[str] = set()
        self._bitmaps = bitmaps
        self._hrefs = hrefs
        self.chunks = [
            f'<svg xmlns="http://www.w3.org/2000/svg" width="{POSTER_WIDTH}" height="{height}" '
            f'viewBox="0 0 {POSTER_WIDTH} {height}" role="img" aria-labelledby="newsletter-title newsletter-desc">',
            '<title id="newsletter-title">Rased weekly operational outlook</title>',
            f'<desc id="newsletter-desc">{escape(digest.alt_text_ar)}</desc>',
            f'<style>{_svg_font_faces()}text{{font-family:"{THMANYAH_FAMILY}","Somar","Segoe UI",system-ui,sans-serif;letter-spacing:0}}</style>',
        ]
        self.defs: list[str] = []

    @contextmanager
    def group(self, layer_id: str):
        self.chunks.append(f'<g id="{layer_id}">')
        yield
        self.chunks.append("</g>")

    def has_image(self, key: str) -> bool:
        return key in self._bitmaps

    def image_size(self, key: str) -> tuple[int, int]:
        return self._bitmaps[key].size

    def rect(self, x: float, y: float, w: float, h: float, fill: str, *, radii: Radii | None = None, opacity: float = 1.0) -> None:
        alpha = "" if opacity >= 1 else f' opacity="{opacity:.2f}"'
        if radii and any(radii):
            self.chunks.append(f'<path d="{_rounded_path(x, y, w, h, radii)}" fill="{fill}"{alpha}/>')
        else:
            self.chunks.append(f'<rect x="{x:.1f}" y="{y:.1f}" width="{w:.1f}" height="{h:.1f}" fill="{fill}"{alpha}/>')

    def gradient(self, gradient_id: str, x: float, y: float, w: float, h: float, stops: GradientStops, line: tuple[float, float, float, float]) -> None:
        x1, y1, x2, y2 = line
        stop_markup = "".join(
            f'<stop offset="{offset:.2f}" stop-color="{color}" stop-opacity="{alpha:.2f}"/>'
            for offset, color, alpha in stops
        )
        self.defs.append(
            f'<linearGradient id="{gradient_id}" gradientUnits="userSpaceOnUse" '
            f'x1="{x1:.1f}" y1="{y1:.1f}" x2="{x2:.1f}" y2="{y2:.1f}">{stop_markup}</linearGradient>'
        )
        self.chunks.append(f'<rect x="{x:.1f}" y="{y:.1f}" width="{w:.1f}" height="{h:.1f}" fill="url(#{gradient_id})"/>')

    def text(self, x: float, y: float, value: object, size: int, color: str, *, bold: bool = False, weight: int | None = None, anchor: str = "end") -> None:
        # direction="ltr" keeps text-anchor unambiguous across renderers while
        # unicode-bidi="plaintext" still lays Arabic runs out right-to-left.
        self.chunks.append(
            f'<text x="{x:.1f}" y="{y:.1f}" text-anchor="{anchor}" direction="ltr" '
            f'unicode-bidi="plaintext" font-size="{size}" font-weight="{_resolve_weight(weight, bold)}" '
            f'fill="{color}">{escape(str(value))}</text>'
        )

    def line(self, x1: float, y1: float, x2: float, y2: float, color: str, width: float = 1.0) -> None:
        self.chunks.append(
            f'<line x1="{x1:.1f}" y1="{y1:.1f}" x2="{x2:.1f}" y2="{y2:.1f}" stroke="{color}" stroke-width="{width:.1f}"/>'
        )

    def polyline(self, points: list[tuple[float, float]], color: str, width: float) -> None:
        path = " ".join(("M" if index == 0 else "L") + f"{px:.1f},{py:.1f}" for index, (px, py) in enumerate(points))
        self.chunks.append(
            f'<path d="{path}" fill="none" stroke="{color}" stroke-width="{width:.1f}" '
            'stroke-linecap="round" stroke-linejoin="round"/>'
        )

    def polygon(self, points: list[tuple[float, float]], fill: str) -> None:
        path = " ".join(("M" if index == 0 else "L") + f"{px:.1f},{py:.1f}" for index, (px, py) in enumerate(points))
        self.chunks.append(f'<path d="{path} Z" fill="{fill}"/>')

    def circle(self, cx: float, cy: float, r: float, fill: str, stroke: str | None = None, stroke_width: float = 0.0, *, opacity: float = 1.0) -> None:
        outline = f' stroke="{stroke}" stroke-width="{stroke_width:.1f}"' if stroke else ""
        alpha = "" if opacity >= 1 else f' opacity="{opacity:.2f}"'
        self.chunks.append(f'<circle cx="{cx:.1f}" cy="{cy:.1f}" r="{r:.1f}" fill="{fill}"{outline}{alpha}/>')

    def arc(self, cx: float, cy: float, r: float, start_deg: float, end_deg: float, color: str, width: float, *, opacity: float = 1.0) -> None:
        alpha = "" if opacity >= 1 else f' opacity="{opacity:.2f}"'
        self.chunks.append(
            f'<path d="{_arc_path(cx, cy, r, start_deg, end_deg)}" fill="none" stroke="{color}" '
            f'stroke-width="{width:.1f}" stroke-linecap="round"{alpha}/>'
        )

    def _shadow_filter(self, blur: float) -> str:
        filter_id = "poster-shadow-" + f"{blur:g}".replace(".", "-")
        if filter_id not in self._filters:
            self._filters.add(filter_id)
            self.defs.append(
                f'<filter id="{filter_id}" x="-30%" y="-80%" width="160%" height="260%">'
                f'<feGaussianBlur stdDeviation="{blur / 2:.1f}"/></filter>'
            )
        return filter_id

    def shadow(self, x: float, y: float, w: float, h: float, *, radii: Radii | None = None, blur: float = 16.0, dy: float = 6.0, opacity: float = 0.11, color: str | None = None) -> None:
        filter_id = self._shadow_filter(blur)
        if radii and any(radii):
            shape = f'<path d="{_rounded_path(x, y + dy, w, h, radii)}"'
        else:
            shape = f'<rect x="{x:.1f}" y="{y + dy:.1f}" width="{w:.1f}" height="{h:.1f}"'
        fill = color or THEME["deep"]
        self.chunks.append(f'{shape} fill="{fill}" opacity="{opacity:.2f}" filter="url(#{filter_id})"/>')

    def image(self, key: str, x: float, y: float, w: float, h: float, *, radii: Radii | None = None, element_id: str | None = None) -> None:
        clip = ""
        if radii and any(radii):
            self._clip_count += 1
            clip_id = f"poster-clip-{self._clip_count}"
            self.defs.append(f'<clipPath id="{clip_id}"><path d="{_rounded_path(x, y, w, h, radii)}"/></clipPath>')
            clip = f' clip-path="url(#{clip_id})"'
        self.chunks.append(
            f'<image id="{element_id or f"newsletter-{key}-hero"}" x="{x:.1f}" y="{y:.1f}" width="{w:.1f}" height="{h:.1f}" '
            f'preserveAspectRatio="xMidYMid meet"{clip} href="{self._hrefs[key]}"/>'
        )

    def finish(self) -> bytes:
        head = self.chunks[:4]
        body = self.chunks[4:]
        return "".join(head + ["<defs>", *self.defs, "</defs>"] + body + ["</svg>"]).encode("utf-8")


_PIL_ANCHORS = {"end": "rs", "start": "ls", "middle": "ms"}


def _shape_ar(value: object) -> str:
    return get_display(_RESHAPER.reshape(str(value or "")))


class _RasterSurface:
    """Rasterise the poster layout with Pillow at a supersampling scale."""

    def __init__(self, scale: int, bitmaps: dict[str, Image.Image], *, height: int = POSTER_HEIGHT) -> None:
        self.scale = scale
        self._bitmaps = bitmaps
        self.canvas = Image.new("RGBA", (POSTER_WIDTH * scale, height * scale), COLORS["background"])
        self.draw = ImageDraw.Draw(self.canvas)
        self._fonts: dict[tuple[int, int], ImageFont.FreeTypeFont] = {}

    def s(self, value: float) -> int:
        return round(value * self.scale)

    def _font(self, size: int, weight: int) -> ImageFont.FreeTypeFont:
        key = (size, weight)
        if key not in self._fonts:
            self._fonts[key] = ImageFont.truetype(str(_font_path(weight)), self.s(size))
        return self._fonts[key]

    @contextmanager
    def group(self, layer_id: str):
        yield

    def has_image(self, key: str) -> bool:
        return key in self._bitmaps

    def image_size(self, key: str) -> tuple[int, int]:
        return self._bitmaps[key].size

    def _corner_mask(self, size: tuple[int, int], radii: Radii | None) -> Image.Image:
        w, h = size
        mask = Image.new("L", size, 255)
        if not radii or not any(radii):
            return mask
        cut = ImageDraw.Draw(mask)
        tl, tr, br, bl = (self.s(r) for r in radii)
        if tl:
            cut.rectangle((0, 0, tl - 1, tl - 1), fill=0)
            cut.ellipse((0, 0, 2 * tl - 1, 2 * tl - 1), fill=255)
        if tr:
            cut.rectangle((w - tr, 0, w - 1, tr - 1), fill=0)
            cut.ellipse((w - 2 * tr, 0, w - 1, 2 * tr - 1), fill=255)
        if br:
            cut.rectangle((w - br, h - br, w - 1, h - 1), fill=0)
            cut.ellipse((w - 2 * br, h - 2 * br, w - 1, h - 1), fill=255)
        if bl:
            cut.rectangle((0, h - bl, bl - 1, h - 1), fill=0)
            cut.ellipse((0, h - 2 * bl, 2 * bl - 1, h - 1), fill=255)
        return mask

    def rect(self, x: float, y: float, w: float, h: float, fill: str, *, radii: Radii | None = None, opacity: float = 1.0) -> None:
        box = (self.s(x), self.s(y), self.s(x + w), self.s(y + h))
        if (not radii or not any(radii)) and opacity >= 1:
            self.draw.rectangle((box[0], box[1], box[2] - 1, box[3] - 1), fill=fill)
            return
        mask = self._corner_mask((box[2] - box[0], box[3] - box[1]), radii)
        if opacity < 1:
            mask = mask.point(lambda value: round(value * opacity))
        self.canvas.paste(fill, box, mask)

    def gradient(self, gradient_id: str, x: float, y: float, w: float, h: float, stops: GradientStops, line: tuple[float, float, float, float]) -> None:
        box = (self.s(x), self.s(y), self.s(x + w), self.s(y + h))
        width, height = box[2] - box[0], box[3] - box[1]
        x1, y1, x2, y2 = (value * self.scale for value in line)
        dx, dy = x2 - x1, y2 - y1
        length_sq = dx * dx + dy * dy or 1.0
        xs = np.arange(width, dtype=np.float32)[None, :] + box[0] - x1
        ys = np.arange(height, dtype=np.float32)[:, None] + box[1] - y1
        t = np.clip((xs * dx + ys * dy) / length_sq, 0.0, 1.0)
        offsets = np.array([stop[0] for stop in stops], dtype=np.float32)
        channels = np.array([[*_hex_rgb(color), alpha * 255.0] for _, color, alpha in stops], dtype=np.float32)
        layer = np.empty((height, width, 4), dtype=np.float32)
        for channel in range(4):
            layer[:, :, channel] = np.interp(t, offsets, channels[:, channel])
        self.canvas.alpha_composite(Image.fromarray(layer.round().astype(np.uint8), "RGBA"), dest=(box[0], box[1]))

    def text(self, x: float, y: float, value: object, size: int, color: str, *, bold: bool = False, weight: int | None = None, anchor: str = "end") -> None:
        self.draw.text(
            (self.s(x), self.s(y)),
            _shape_ar(value),
            font=self._font(size, _resolve_weight(weight, bold)),
            fill=color,
            anchor=_PIL_ANCHORS[anchor],
        )

    def line(self, x1: float, y1: float, x2: float, y2: float, color: str, width: float = 1.0) -> None:
        self.draw.line((self.s(x1), self.s(y1), self.s(x2), self.s(y2)), fill=color, width=max(1, self.s(width)))

    def polyline(self, points: list[tuple[float, float]], color: str, width: float) -> None:
        if len(points) < 2:
            return
        self.draw.line([(self.s(px), self.s(py)) for px, py in points], fill=color, width=max(1, self.s(width)), joint="curve")

    def polygon(self, points: list[tuple[float, float]], fill: str) -> None:
        if len(points) < 3:
            return
        self.draw.polygon([(self.s(px), self.s(py)) for px, py in points], fill=fill)

    def _overlay(self, box: tuple[int, int, int, int], painter) -> None:
        layer = Image.new("RGBA", (box[2] - box[0], box[3] - box[1]), (0, 0, 0, 0))
        painter(ImageDraw.Draw(layer), box[0], box[1])
        self.canvas.alpha_composite(layer, dest=(box[0], box[1]))

    def circle(self, cx: float, cy: float, r: float, fill: str, stroke: str | None = None, stroke_width: float = 0.0, *, opacity: float = 1.0) -> None:
        bbox = (self.s(cx - r), self.s(cy - r), self.s(cx + r), self.s(cy + r))
        if opacity >= 1:
            self.draw.ellipse(bbox, fill=fill, outline=stroke, width=max(1, self.s(stroke_width)) if stroke else 0)
            return
        rgba = (*_hex_rgb(fill), round(255 * opacity))

        def painter(draw: ImageDraw.ImageDraw, ox: int, oy: int) -> None:
            draw.ellipse((bbox[0] - ox, bbox[1] - oy, bbox[2] - ox, bbox[3] - oy), fill=rgba)

        self._overlay((bbox[0], bbox[1], bbox[2] + 1, bbox[3] + 1), painter)

    def arc(self, cx: float, cy: float, r: float, start_deg: float, end_deg: float, color: str, width: float, *, opacity: float = 1.0) -> None:
        pad = self.s(width) + 2
        bbox = (self.s(cx - r), self.s(cy - r), self.s(cx + r), self.s(cy + r))
        rgba = (*_hex_rgb(color), round(255 * opacity))

        def painter(draw: ImageDraw.ImageDraw, ox: int, oy: int) -> None:
            draw.arc((bbox[0] - ox, bbox[1] - oy, bbox[2] - ox, bbox[3] - oy), start_deg, end_deg, fill=rgba, width=max(1, self.s(width)))

        self._overlay((bbox[0] - pad, bbox[1] - pad, bbox[2] + pad, bbox[3] + pad), painter)

    def shadow(self, x: float, y: float, w: float, h: float, *, radii: Radii | None = None, blur: float = 16.0, dy: float = 6.0, opacity: float = 0.11, color: str | None = None) -> None:
        pad = self.s(blur) * 2
        inner = self._corner_mask((self.s(w), self.s(h)), radii)
        mask = Image.new("L", (inner.width + 2 * pad, inner.height + 2 * pad), 0)
        mask.paste(inner, (pad, pad))
        mask = mask.filter(ImageFilter.GaussianBlur(self.s(blur) / 2)).point(lambda value: round(value * opacity))
        self.canvas.paste(color or THEME["deep"], (self.s(x) - pad, self.s(y + dy) - pad), mask)

    def image(self, key: str, x: float, y: float, w: float, h: float, *, radii: Radii | None = None, element_id: str | None = None) -> None:
        target = (self.s(w), self.s(h))
        bitmap = self._bitmaps[key]
        if bitmap.size != target:
            bitmap = bitmap.resize(target, Image.Resampling.LANCZOS)
        mask = self._corner_mask(target, radii)
        if bitmap.mode == "RGBA":
            mask = ImageChops.multiply(mask, bitmap.getchannel("A"))
            bitmap = bitmap.convert("RGB")
        self.canvas.paste(bitmap, (self.s(x), self.s(y)), mask)


def _draw_header(surface, digest: WeeklyNewsletter) -> None:
    right = CONTENT_RIGHT
    surface.rect(0, 0, POSTER_WIDTH, HEADER_HEIGHT, THEME["sky"])
    hx, hy, hw, hh = HERO_BOX
    if surface.has_image("hero"):
        surface.image("hero", hx, hy, hw, hh, radii=HERO_RADII, element_id="newsletter-rased-hero")
    surface.gradient("newsletter-hero-gradient", 0, 0, POSTER_WIDTH, HEADER_HEIGHT, HERO_GRADIENT_STOPS, HERO_GRADIENT_LINE)

    # Restrained radar motif in the sky above the canopy: two thin arcs and
    # three tracking points.
    arc_cx, arc_cy = 330, 236
    surface.arc(arc_cx, arc_cy, 150, 208, 332, THEME["turquoise"], 1.3, opacity=0.35)
    surface.arc(arc_cx, arc_cy, 190, 214, 326, THEME["turquoise"], 1.1, opacity=0.22)
    for angle in (222, 266, 314):
        radians = math.radians(angle)
        surface.circle(arc_cx + 150 * math.cos(radians), arc_cy + 150 * math.sin(radians), 2.6, THEME["turquoise"], opacity=0.55)

    with surface.group("newsletter-hero-week"):
        lines = _week_display_lines(digest.week_label_ar)
        widest = max([_text_width(line, 20, 700) for line in lines] + [_text_width("الأسبوع", 14, 500)])
        plate_w = max(WEEK_PLATE_WIDTH, round(widest) + 48)
        plate_h = 60 if len(lines) == 1 else 88
        plate_x = CONTENT_LEFT
        plate_y = WEEK_PLATE_TOP
        surface.shadow(plate_x, plate_y, plate_w, plate_h, radii=(12, 12, 12, 12), blur=PILL_SHADOW[0], dy=PILL_SHADOW[1], opacity=0.14)
        surface.rect(plate_x, plate_y, plate_w, plate_h, COLORS["white"], radii=(12, 12, 12, 12))
        surface.rect(plate_x + plate_w - 9, plate_y + 12, 4, plate_h - 24, THEME["gold"], radii=(2, 2, 2, 2))
        text_right = plate_x + plate_w - 22
        surface.text(text_right, plate_y + 23, "الأسبوع", 14, THEME["teal"], weight=500)
        surface.text(text_right, plate_y + 48, lines[0], 20, THEME["deep"], weight=700)
        if len(lines) > 1:
            surface.text(text_right, plate_y + 78, lines[1], 20, THEME["deep"], weight=700)

    surface.rect(right - 6, LOGO_TOP + 2, 6, LOGO_HEIGHT - 4, THEME["gold"], radii=(3, 3, 3, 3))
    if surface.has_image("logo"):
        lx, ly, lw, lh = _logo_box(surface.image_size("logo"))
        surface.image("logo", lx, ly, lw, lh, element_id="newsletter-rased-logo")
    else:
        surface.text(LOGO_RIGHT, LOGO_TOP + 52, "راصد", 48, THEME["deep"], weight=900)
    surface.text(LOGO_RIGHT, 126, "الرؤية التشغيلية للأسبوع القادم", 20, THEME["deep"], weight=500)
    # The headline auto-fits so every port name stays inside the margins.
    headline = f"منفذ {digest.port_name}"
    headline_size = _fit_text_size(headline, CONTENT_WIDTH - 60, size=HEADLINE_SIZE, minimum=HEADLINE_MIN_SIZE, weight=900)
    surface.text(right, 186, headline, headline_size, THEME["deep"], weight=900)

    surface.rect(0, HEADER_HEIGHT - 3, POSTER_WIDTH, 3, THEME["gold"])


def _draw_band(surface, key: str, y: float, title: str) -> None:
    x, w, h = CONTENT_LEFT, CONTENT_WIDTH, BAND_HEIGHT
    surface.shadow(x, y, w, h, radii=PANEL_RADII, blur=CARD_SHADOW[0], dy=CARD_SHADOW[1], opacity=CARD_SHADOW[2])
    if surface.has_image(key):
        surface.image(key, x, y, w, h, radii=PANEL_RADII)
    else:
        surface.rect(x, y, w, h, COLORS["photo_fallback"], radii=PANEL_RADII)
    surface.rect(x, y, w, h, COLORS["overlay"], radii=PANEL_RADII, opacity=0.30)
    surface.rect(CONTENT_RIGHT - 31, y + 18, 5, 36, COLORS["gold"], radii=BAR_RADII)
    surface.text(CONTENT_RIGHT - 46, y + 46, title, 26, COLORS["white"], weight=700)


def _draw_movement_panel(surface, section: NewsletterSection, x: float, y: float) -> None:
    right = x + COLUMN_WIDTH - 26
    left = x + 26
    accent = COLORS["teal"] if section.group in {1, 2} else COLORS["green"]
    surface.shadow(x, y, COLUMN_WIDTH, PANEL_HEIGHT, radii=PANEL_RADII, blur=CARD_SHADOW[0], dy=CARD_SHADOW[1], opacity=CARD_SHADOW[2])
    surface.rect(x, y, COLUMN_WIDTH, PANEL_HEIGHT, COLORS["white"], radii=PANEL_RADII)
    surface.rect(right + 8, y + 26, 5, 32, accent, radii=BAR_RADII)
    surface.text(right, y + 50, section.title_ar, 24, COLORS["ink"], weight=700)
    if section.quality != "complete":
        surface.text(left, y + 50, _coverage_label(section), 14, COLORS["red"], weight=500, anchor="start")

    surface.text(right, y + 100, "الذروة المتوقعة", 15, COLORS["green"], weight=500)
    if section.peaks:
        top = section.peaks[0]
        surface.text(right, y + 138, _peak_when(top), 26, COLORS["ink"], weight=700)
        surface.rect(right - 118, y + 152, 118, 28, COLORS["red"], radii=PILL_RADII)
        surface.circle(right - 16, y + 166, 4, COLORS["white"])
        surface.text(right - 28, y + 171, "ذروة الأسبوع", 13, COLORS["white"], weight=700)
        surface.text(left, y + 138, _format_value(top.value), 56, COLORS["orange"], weight=900, anchor="start")
        surface.text(left, y + 164, _concise_unit(section), 15, COLORS["ink"], weight=500, anchor="start")
    else:
        surface.text(left, y + 138, "البيانات غير متوفرة", 16, COLORS["muted"], weight=500, anchor="start")

    # Hairline separating the headline peak block from the weekly chart.
    surface.line(left, y + 188, right, y + 188, COLORS["grid"], 1)
    surface.text(right, y + 208, _chart_metric_title(section), 14, COLORS["ink"], weight=700)
    surface.text(left, y + 208, _chart_context_label(section), 14, COLORS["muted"], weight=400, anchor="start")

    plot_x, plot_y, plot_h = x + 74, y + 226, 148
    plot_w = right - plot_x
    chart_points, maximum, scale_max = _chart_geometry(section, x=plot_x, y=plot_y, width=plot_w, height=plot_h)
    has_values = maximum > 0 or any(point is not None for point in chart_points)
    for fraction in (0.0, 0.5, 1.0):
        gy = plot_y + plot_h - plot_h * fraction
        surface.line(plot_x - 8, gy, right, gy, COLORS["grid"], 1)
        if has_values:
            surface.text(plot_x - 12, gy + 4, _format_value(scale_max * fraction), 12, COLORS["muted"], weight=400)
    if not has_values:
        surface.text(
            plot_x + plot_w / 2,
            plot_y + plot_h / 2 + 6,
            "لا تتوفر بيانات كافية لعرض حركة الأسبوع",
            15,
            COLORS["muted"],
            weight=500,
            anchor="middle",
        )

    baseline = plot_y + plot_h
    top_date = section.peaks[0].date if section.peaks else None
    peak_point = next(
        (point for model, point in zip(section.points, chart_points) if point is not None and model.date == top_date),
        None,
    )
    if peak_point is not None:
        # Soft vertical guide that ties the peak marker to its day label.
        surface.line(peak_point[0], plot_y + 4, peak_point[0], baseline, COLORS["peak_guide"], 1.5)

    segments: list[list[tuple[float, float]]] = []
    current: list[tuple[float, float]] = []
    for point in chart_points:
        if point is None:
            if current:
                segments.append(current)
                current = []
        else:
            current.append(point)
    if current:
        segments.append(current)
    for segment in segments:
        if len(segment) > 1:
            surface.polygon(segment + [(segment[-1][0], baseline), (segment[0][0], baseline)], COLORS["area"])
            surface.polyline(segment, COLORS["orange"], 4)

    for model, point in zip(section.points, chart_points):
        is_peak = model.date == top_date
        if point is not None:
            if is_peak:
                surface.circle(point[0], point[1], 12, COLORS["red"], opacity=0.12)
            surface.circle(
                point[0],
                point[1],
                6 if is_peak else 3.5,
                COLORS["white"],
                COLORS["red"] if is_peak else COLORS["orange"],
                3,
            )
    for index, model in enumerate(section.points):
        label_x = plot_x + plot_w - (index / max(1, len(section.points) - 1)) * plot_w
        surface.text(label_x, baseline + 22, model.day_ar, 14, COLORS["red"] if model.date == top_date else COLORS["muted"], weight=500, anchor="middle")

    strip_y = y + 412
    strip_w = right - left
    surface.rect(left, strip_y, strip_w, 50, COLORS["soft"], radii=(10, 10, 10, 10))
    cell = strip_w / 3
    for divider in (1, 2):
        surface.line(left + divider * cell, strip_y + 10, left + divider * cell, strip_y + 40, COLORS["grid"], 1)
    for peak_index, peak in enumerate(section.peaks[:3]):
        cell_right = right - peak_index * cell - 14
        rank_color = (COLORS["red"], COLORS["orange"], COLORS["teal"])[peak_index]
        surface.text(cell_right, strip_y + 20, f"{peak_index + 1} - {peak.day_ar}", 14, rank_color, weight=700)
        surface.text(cell_right, strip_y + 41, _peak_value_label(peak), 16, COLORS["ink"], weight=700)


# --- Glance style -----------------------------------------------------------
# A lay-reader variant of the four movement panels (ISOTYPE-inspired): one big
# number, a plain-language peak, a pictogram, and a seven-day "signal meter"
# strip with worded levels — readable in a single glance without chart skills.
# The detailed style above remains untouched and stays the default everywhere.

GLANCE_LEVELS = {
    1: ("منخفض", COLORS["teal"]),
    2: ("متوسط", COLORS["gold"]),
    3: ("مرتفع", COLORS["orange"]),
    4: ("الذروة", COLORS["red"]),
}


def _friendly_hour(hour: int) -> str:
    """12-hour Arabic wording lay readers use (\"8 مساء\" rather than 20:00)."""
    if hour == 0:
        return "12 ليلا"
    if hour < 12:
        return f"{hour} صباحا"
    if hour == 12:
        return "12 ظهرا"
    return f"{hour - 12} مساء"


def _friendly_hour_short(hour: int) -> str:
    if hour == 0:
        return "12ل"
    if hour < 12:
        return f"{hour}ص"
    if hour == 12:
        return "12ظ"
    return f"{hour - 12}م"


def _peak_when_glance(peak: PeakWindow) -> str:
    if peak.hour is None:
        return peak.day_ar
    return f"{peak.day_ar}، {_friendly_hour(peak.hour)}"


def _glance_levels(section: NewsletterSection) -> list[int | None]:
    """Map each day to a worded load level relative to the week's own peak."""
    maximum = max((point.value for point in section.points if point.value is not None), default=0.0)
    peak_date = section.peaks[0].date if section.peaks else None
    levels: list[int | None] = []
    for point in section.points:
        if point.value is None:
            levels.append(None)
        elif point.date == peak_date:
            levels.append(4)
        elif maximum <= 0:
            levels.append(1)
        else:
            share = point.value / maximum
            levels.append(3 if share >= 0.85 else 2 if share >= 0.55 else 1)
    return levels


def _draw_glyph(surface, kind: str, cx: float, cy: float, color: str) -> None:
    """Tiny pictogram drawn with primitives so both exports stay crisp."""
    if kind == "passenger":
        surface.circle(cx, cy - 9, 5.5, color)
        surface.rect(cx - 10, cy - 1, 20, 14, color, radii=(9.0, 9.0, 3.0, 3.0))
    else:
        surface.rect(cx - 22, cy - 9, 27, 16, color, radii=(3.0, 3.0, 2.0, 2.0))
        surface.rect(cx + 7, cy - 4, 14, 11, color, radii=(2.0, 6.0, 2.0, 2.0))
        surface.circle(cx - 13, cy + 9, 3.4, color)
        surface.circle(cx + 12, cy + 9, 3.4, color)


def _draw_movement_panel_glance(surface, section: NewsletterSection, x: float, y: float) -> None:
    """Glance panel: big number, plain-language peak, and day-level meters."""
    right = x + COLUMN_WIDTH - 26
    left = x + 26
    accent = COLORS["teal"] if section.group in {1, 2} else COLORS["green"]
    surface.shadow(x, y, COLUMN_WIDTH, PANEL_HEIGHT, radii=PANEL_RADII, blur=CARD_SHADOW[0], dy=CARD_SHADOW[1], opacity=CARD_SHADOW[2])
    surface.rect(x, y, COLUMN_WIDTH, PANEL_HEIGHT, COLORS["white"], radii=PANEL_RADII)
    surface.rect(right + 8, y + 26, 5, 32, accent, radii=BAR_RADII)
    surface.text(right, y + 50, section.title_ar, 24, COLORS["ink"], weight=700)
    _draw_glyph(surface, "passenger" if section.group in {1, 2} else "truck", left + 26, y + 40, accent)
    if section.quality != "complete":
        surface.text(left, y + 78, _coverage_label(section), 13, COLORS["red"], weight=500, anchor="start")

    surface.text(right, y + 102, "الذروة المتوقعة", 15, COLORS["green"], weight=500)
    if section.peaks:
        top = section.peaks[0]
        when = _peak_when_glance(top)
        when_size = _fit_text_size(when, 212, size=25, minimum=18, weight=700)
        surface.text(right, y + 140, when, when_size, COLORS["ink"], weight=700)
        surface.rect(right - 118, y + 154, 118, 28, COLORS["red"], radii=PILL_RADII)
        surface.circle(right - 16, y + 168, 4, COLORS["white"])
        surface.text(right - 28, y + 173, "ذروة الأسبوع", 13, COLORS["white"], weight=700)
        value = _format_value(top.value)
        value_size = _fit_text_size(value, 214, size=60, minimum=44, weight=900)
        surface.text(left, y + 146, value, value_size, COLORS["orange"], weight=900, anchor="start")
        surface.text(left, y + 172, _concise_unit(section), 15, COLORS["ink"], weight=500, anchor="start")
    else:
        surface.text(left, y + 140, "البيانات غير متوفرة", 16, COLORS["muted"], weight=500, anchor="start")

    surface.line(left, y + 196, right, y + 196, COLORS["grid"], 1)
    surface.text(right, y + 220, "مستوى الحركة المتوقع لكل يوم", 15, COLORS["ink"], weight=700)

    levels = _glance_levels(section)
    chip_top = y + 234
    chip_h = 150
    chip_w = 56.0
    gap = (right - left - 7 * chip_w) / 6
    for index, (point, level) in enumerate(zip(section.points, levels)):
        chip_right = right - index * (chip_w + gap)
        chip_x = chip_right - chip_w
        is_peak = level == 4
        if is_peak:
            surface.rect(chip_x - 1.5, chip_top - 1.5, chip_w + 3, chip_h + 3, COLORS["red"], radii=(11, 11, 11, 11))
        surface.rect(chip_x, chip_top, chip_w, chip_h, COLORS["soft"], radii=(10, 10, 10, 10))
        chip_cx = chip_x + chip_w / 2
        if is_peak:
            name_color = COLORS["red"]
        elif level:
            name_color = COLORS["ink"]
        else:
            name_color = COLORS["muted"]
        surface.text(chip_cx, chip_top + 26, point.day_ar, 14, name_color, weight=700, anchor="middle")
        # Signal-bar meter: universally read as "how strong", no chart skills needed.
        bars_base = chip_top + 104
        bar_w, bar_gap = 7.0, 3.5
        bars_left = chip_cx - (4 * bar_w + 3 * bar_gap) / 2
        for bar_index in range(4):
            bar_h = 13 + bar_index * 9
            bar_x = bars_left + bar_index * (bar_w + bar_gap)
            filled = level is not None and level > bar_index
            bar_color = GLANCE_LEVELS[level][1] if filled else COLORS["grid"]
            surface.rect(bar_x, bars_base - bar_h, bar_w, bar_h, bar_color, radii=BAR_RADII)
        if level:
            surface.text(chip_cx, chip_top + 134, GLANCE_LEVELS[level][0], 13, GLANCE_LEVELS[level][1], weight=700, anchor="middle")
        else:
            surface.text(chip_cx, chip_top + 134, "لا بيانات", 13, COLORS["muted"], weight=500, anchor="middle")

    # Worded legend so the colour scale needs no prior knowledge.
    legend_y = y + 408
    slot = (right - left) / 4
    for item_index, level in enumerate((1, 2, 3, 4)):
        label, color = GLANCE_LEVELS[level]
        slot_right = right - item_index * slot
        surface.circle(slot_right - 14, legend_y - 5, 5, color)
        surface.text(slot_right - 26, legend_y, label, 13, COLORS["muted"], weight=500)

    # Ranked top times: badge, plain day/hour, and the expected count in the
    # same orange the big number uses, so the reader links them instantly.
    strip_y = y + 424
    surface.rect(left, strip_y, right - left, 46, COLORS["soft"], radii=(10, 10, 10, 10))
    if section.peaks:
        cell = (right - left) / 3
        for divider in (1, 2):
            surface.line(left + divider * cell, strip_y + 10, left + divider * cell, strip_y + 36, COLORS["grid"], 1)
        for peak_index, peak in enumerate(section.peaks[:3]):
            cell_right = right - peak_index * cell
            badge_color = (COLORS["red"], COLORS["orange"], COLORS["teal"])[peak_index]
            badge_cx = cell_right - 16
            surface.circle(badge_cx, strip_y + 23, 9, badge_color)
            surface.text(badge_cx, strip_y + 28, str(peak_index + 1), 13, COLORS["white"], weight=700, anchor="middle")
            when = peak.day_ar if peak.hour is None else f"{peak.day_ar} {_friendly_hour_short(peak.hour)}"
            surface.text(badge_cx - 14, strip_y + 20, when, 13, COLORS["ink"], weight=700)
            surface.text(badge_cx - 14, strip_y + 40, _format_value(peak.value), 16, COLORS["orange"], weight=700)
    else:
        surface.text(right - 14, strip_y + 29, "البيانات غير متوفرة", 14, COLORS["muted"], weight=500)


PosterStyle = Literal["detailed", "glance"]
_PANEL_RENDERERS = {
    "detailed": _draw_movement_panel,
    "glance": _draw_movement_panel_glance,
}


def _events_card_height(digest: WeeklyNewsletter, columns: int) -> int:
    """Card height that hugs the actual number of event rows."""
    count = len(_visible_events(digest.events)[0])
    if not count:
        return EVENTS_EMPTY_HEIGHT
    rows = math.ceil(count / columns)
    return EVENTS_ROWS_TOP + rows * EVENT_ROW_HEIGHT + EVENTS_BOTTOM_PAD


def poster_height(digest: WeeklyNewsletter, *, expand_events: bool = False) -> int:
    """Grow only the events area; preserve the existing canvas for quiet weeks."""
    columns = _event_columns(digest, expand_events=expand_events)
    extra = max(0, _events_card_height(digest, columns) - EVENTS_MAX_HEIGHT)
    height = POSTER_HEIGHT + extra
    if height > 12000:
        raise PosterCapacityError("Weekly events exceed the 12000px rendering safety limit; no events were omitted.")
    return height


def _draw_event_rows(surface, digest: WeeklyNewsletter, columns: int, *, right: float, left: float, rows_top: float) -> None:
    """Shared soft-card event rows used by both poster styles."""
    visible_events, _ = _visible_events(digest.events)
    gutter = 24
    column_w = (right - left - gutter * (columns - 1)) / columns
    row_h = EVENT_ROW_HEIGHT
    name_size = 16 if columns == EVENT_STANDARD_COLUMNS else 15
    max_chars = 40 if columns == EVENT_STANDARD_COLUMNS else 26
    for index, event in enumerate(visible_events):
        column = index % columns
        row = index // columns
        column_right = right - column * (column_w + gutter)
        row_y = rows_top + row * row_h
        event_day = date.fromisoformat(event.date)
        # Each event sits on a soft card with a white date chip on its right.
        surface.rect(column_right - column_w, row_y + 3, column_w, row_h - 6, COLORS["soft"], radii=(12, 12, 12, 12))
        surface.rect(column_right - 62, row_y + 10, 52, row_h - 20, COLORS["white"], radii=(9, 9, 9, 9))
        surface.text(column_right - 36, row_y + 37, str(event_day.day), 26, COLORS["teal"], weight=700, anchor="middle")
        surface.text(column_right - 36, row_y + 56, AR_MONTHS[event_day.month], 13, COLORS["green"], weight=500, anchor="middle")
        surface.text(column_right - 80, row_y + 26, event.day_ar, 14, COLORS["muted"], weight=500)
        for line_index, name_line in enumerate(_wrap_event_name(_event_display_name(event.name), max_chars=max_chars, max_lines=2)):
            surface.text(column_right - 80, row_y + 45 + line_index * 19, name_line, name_size, COLORS["ink"], weight=700)


def _draw_events(surface, digest: WeeklyNewsletter, columns: int) -> None:
    x, y, w, h = CONTENT_LEFT, EVENTS_TOP, CONTENT_WIDTH, _events_card_height(digest, columns)
    right = x + w - 28
    left = x + 28
    surface.shadow(x, y, w, h, radii=PANEL_RADII, blur=CARD_SHADOW[0], dy=CARD_SHADOW[1], opacity=CARD_SHADOW[2])
    surface.rect(x, y, w, h, COLORS["white"], radii=PANEL_RADII)
    surface.rect(right + 8, y + 28, 5, 34, COLORS["teal"], radii=BAR_RADII)
    surface.text(right, y + 58, "الأحداث", 28, COLORS["ink"], weight=700)
    surface.line(left, y + 80, right, y + 80, COLORS["grid"], 1)
    visible_events, _ = _visible_events(digest.events)
    if not visible_events:
        surface.text(right, y + 118, "لا توجد أحداث مسجلة لهذا الأسبوع", 18, COLORS["muted"], weight=500)
        return
    _draw_event_rows(surface, digest, columns, right=right, left=left, rows_top=y + EVENTS_ROWS_TOP)


def _draw_events_week_map(surface, digest: WeeklyNewsletter, *, right: float, left: float, top: float) -> None:
    """Seven day cells mirroring the movement chips, with an event counter."""
    start = date.fromisoformat(digest.week_start)
    counts: dict[str, int] = {}
    for event in digest.events:
        counts[event.date] = counts.get(event.date, 0) + 1
    cell_gap = 6.0
    cell_h = 44.0
    cell_w = (right - left - 6 * cell_gap) / 7
    for offset in range(7):
        day = start + timedelta(days=offset)
        count = counts.get(day.isoformat(), 0)
        cell_right = right - offset * (cell_w + cell_gap)
        cell_x = cell_right - cell_w
        cell_cx = cell_x + cell_w / 2
        surface.rect(cell_x, top, cell_w, cell_h, COLORS["soft"], radii=(9, 9, 9, 9), opacity=1.0 if count else 0.35)
        surface.text(cell_cx, top + 18, AR_DAYS[day.weekday()], 13, COLORS["ink"] if count else COLORS["muted"], weight=700 if count else 500, anchor="middle")
        if count:
            # Calendar convention (phone month view): one dot per event,
            # capped at three — a count the eye reads without digits.
            shown = min(count, 3)
            spacing = 12.0
            first_cx = cell_cx + spacing * (shown - 1) / 2
            for dot_index in range(shown):
                surface.circle(first_cx - dot_index * spacing, top + 32, 3.6, COLORS["teal"])


def _draw_events_glance(surface, digest: WeeklyNewsletter, columns: int) -> None:
    """Glance events card: a week map in the header ties events to the days above."""
    x, y, w, h = CONTENT_LEFT, EVENTS_TOP, CONTENT_WIDTH, _events_card_height(digest, columns)
    right = x + w - 28
    left = x + 28
    surface.shadow(x, y, w, h, radii=PANEL_RADII, blur=CARD_SHADOW[0], dy=CARD_SHADOW[1], opacity=CARD_SHADOW[2])
    surface.rect(x, y, w, h, COLORS["white"], radii=PANEL_RADII)
    surface.rect(right + 8, y + 28, 5, 34, COLORS["teal"], radii=BAR_RADII)
    surface.text(right, y + 58, "الأحداث", 28, COLORS["ink"], weight=700)
    visible_events, _ = _visible_events(digest.events)
    if visible_events:
        _draw_events_week_map(surface, digest, right=right - 150, left=left, top=y + 26)
    surface.line(left, y + 80, right, y + 80, COLORS["grid"], 1)
    if not visible_events:
        surface.text(right, y + 118, "لا توجد أحداث مسجلة لهذا الأسبوع", 18, COLORS["muted"], weight=500)
        return
    _draw_event_rows(surface, digest, columns, right=right, left=left, rows_top=y + EVENTS_ROWS_TOP)


_EVENTS_RENDERERS = {
    "detailed": _draw_events,
    "glance": _draw_events_glance,
}


def _draw_footer(surface, top: float) -> None:
    width = 400
    x = (POSTER_WIDTH - width) / 2
    surface.shadow(x, top, width, FOOTER_HEIGHT, radii=(23, 23, 23, 23), blur=PILL_SHADOW[0], dy=PILL_SHADOW[1], opacity=PILL_SHADOW[2])
    surface.rect(x, top, width, FOOTER_HEIGHT, COLORS["teal"], radii=(23, 23, 23, 23))
    surface.rect(x + width / 2 - 18, top + FOOTER_HEIGHT - 9, 36, 3, COLORS["gold"], radii=(1.5, 1.5, 1.5, 1.5))
    surface.text(POSTER_WIDTH / 2, top + 28, "عرض التفاصيل في راصد", 18, COLORS["white"], weight=700, anchor="middle")


def _draw_poster(surface, digest: WeeklyNewsletter, style: PosterStyle = "detailed", *, expand_events: bool = False) -> None:
    """Shared layout pass used by both the SVG and PNG renderers."""
    try:
        panel_renderer = _PANEL_RENDERERS[style]
        events_renderer = _EVENTS_RENDERERS[style]
    except KeyError as exc:
        raise ValueError(f"poster style must be one of {sorted(_PANEL_RENDERERS)}, got {style!r}") from exc
    columns = _event_columns(digest, expand_events=expand_events)
    height = poster_height(digest, expand_events=expand_events)
    with surface.group("layer-background"):
        surface.rect(0, 0, POSTER_WIDTH, height, COLORS["background"])
    with surface.group("layer-brand"):
        _draw_header(surface, digest)

    by_group = {section.group: section for section in digest.sections}
    grid = (("passenger", (1, 2)), ("cargo", (3, 4)))
    for (band_y, panel_y), (key, groups) in zip(MOVEMENT_ROWS, grid):
        row_sections = [by_group[group] for group in groups if group in by_group]
        if not row_sections:
            continue
        with surface.group(f"layer-context-visual-{key}"):
            _draw_band(surface, key, band_y, _flow_visual_title(row_sections[0]))
        for column_index, section in enumerate(row_sections):
            panel_x = RIGHT_COLUMN_X if column_index == 0 else LEFT_COLUMN_X
            with surface.group(f"layer-flow-{section.group}"):
                panel_renderer(surface, section, panel_x, panel_y)

    with surface.group("layer-events"):
        events_renderer(surface, digest, columns)
    with surface.group("layer-footer"):
        _draw_footer(surface, EVENTS_TOP + _events_card_height(digest, columns) + FOOTER_GAP)


def render_svg(digest: WeeklyNewsletter, *, style: PosterStyle = "detailed", expand_events: bool = False) -> bytes:
    height = poster_height(digest, expand_events=expand_events)
    surface = _SvgSurface(digest, _poster_bitmaps(), _poster_hrefs(), height=height)
    _draw_poster(surface, digest, style, expand_events=expand_events)
    return surface.finish()


def render_png(digest: WeeklyNewsletter, *, scale: int = 2, style: PosterStyle = "detailed", expand_events: bool = False) -> bytes:
    """Render at the original width, optionally extending only for overflow events."""
    height = poster_height(digest, expand_events=expand_events)
    surface = _RasterSurface(max(1, scale), _poster_bitmaps(), height=height)
    _draw_poster(surface, digest, style, expand_events=expand_events)
    image = surface.canvas
    if image.size != (POSTER_WIDTH, height):
        image = image.resize((POSTER_WIDTH, height), Image.Resampling.LANCZOS)
    output = BytesIO()
    image.convert("RGB").save(output, format="PNG", optimize=True)
    return output.getvalue()


def _safe_dashboard_url(value: str | None) -> str:
    configured = value or os.getenv("RASED_PUBLIC_URL", "") or "/rased"
    parsed = urlparse(configured)
    if parsed.scheme and parsed.scheme not in {"http", "https"}:
        raise ValueError("dashboard_url must use http or https")
    if parsed.netloc and not parsed.scheme:
        raise ValueError("dashboard_url must not be protocol-relative")
    if not parsed.scheme and not configured.startswith("/"):
        raise ValueError("dashboard_url must be an absolute HTTP URL or a root-relative path")
    return configured


def render_plain_text(digest: WeeklyNewsletter, *, dashboard_url: str | None = None) -> str:
    lines = [
        "\u0631\u0627\u0635\u062f - \u0627\u0644\u0631\u0624\u064a\u0629 \u0627\u0644\u062a\u0634\u063a\u064a\u0644\u064a\u0629 \u0644\u0644\u0623\u0633\u0628\u0648\u0639 \u0627\u0644\u0642\u0627\u062f\u0645",
        f"\u0645\u0646\u0641\u0630 {digest.port_name}",
        digest.week_label_ar,
        "",
    ]
    for section in digest.sections:
        lines.append(section.title_ar)
        if section.peaks:
            for index, peak in enumerate(section.peaks, start=1):
                when = f"{peak.day_ar} {peak.hour:02d}:00" if peak.hour is not None else peak.day_ar
                lines.append(f"{index}. {when}: {_format_value(peak.value)} {section.unit_ar}")
        else:
            lines.append("\u0627\u0644\u0628\u064a\u0627\u0646\u0627\u062a \u063a\u064a\u0631 \u0645\u062a\u0648\u0641\u0631\u0629")
        lines.append("")
    lines.append("\u0627\u0644\u0623\u062d\u062f\u0627\u062b")
    if digest.events:
        for event in digest.events:
            lines.append(f"- {event.day_ar} {event.date}: {event.name}")
    else:
        lines.append("\u0644\u0627 \u062a\u0648\u062c\u062f \u0623\u062d\u062f\u0627\u062b \u0645\u0633\u062c\u0644\u0629 \u0644\u0647\u0630\u0627 \u0627\u0644\u0623\u0633\u0628\u0648\u0639")
    lines.extend(["", f"\u0639\u0631\u0636 \u0627\u0644\u062a\u0641\u0627\u0635\u064a\u0644: {_safe_dashboard_url(dashboard_url)}"])
    return "\n".join(lines)


def render_email_html(
    digest: WeeklyNewsletter,
    *,
    dashboard_url: str | None = None,
    image_cid: str = "rased-weekly-image",
) -> str:
    url = escape(_safe_dashboard_url(dashboard_url), quote=True)
    alt = escape(digest.alt_text_ar, quote=True)
    return f"""<!doctype html>
<html lang="ar" dir="rtl">
  <head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
  <body style="margin:0;background:#eef4f5;font-family:Arial,sans-serif;direction:rtl">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background:#eef4f5">
      <tr><td align="center" style="padding:18px 8px">
        <table role="presentation" width="600" cellspacing="0" cellpadding="0" border="0" style="width:100%;max-width:600px;background:#fff">
          <tr><td>
            <a href="{url}" style="display:block;text-decoration:none;border:0">
              <img src="cid:{escape(image_cid, quote=True)}" width="600" alt="{alt}" style="display:block;width:100%;max-width:600px;height:auto;border:0">
            </a>
          </td></tr>
        </table>
      </td></tr>
    </table>
  </body>
</html>"""


def render_eml(
    digest: WeeklyNewsletter,
    *,
    dashboard_url: str | None = None,
    sender: str = "",
    recipient: str = "",
    png_data: bytes | None = None,
) -> bytes:
    png = png_data if png_data is not None else render_png(digest)
    message = EmailMessage(policy=SMTP)
    message["X-Unsent"] = "1"
    message["Subject"] = f"\u0631\u0627\u0635\u062f | {digest.port_name} | {digest.week_label_ar}"
    if sender:
        message["From"] = sender
    if recipient:
        message["To"] = recipient
    message.set_content(render_plain_text(digest, dashboard_url=dashboard_url))
    message.add_alternative(render_email_html(digest, dashboard_url=dashboard_url), subtype="html")
    html_part = message.get_payload()[-1]
    html_part.add_related(
        png,
        maintype="image",
        subtype="png",
        cid="<rased-weekly-image>",
        filename=f"rased-weekly-{digest.port_cd}-{digest.week_start}.png",
        disposition="inline",
    )
    return message.as_bytes()


def render_json(digest: WeeklyNewsletter) -> bytes:
    return json.dumps(digest.to_dict(), ensure_ascii=False, indent=2).encode("utf-8")


def render_bundle(
    digest: WeeklyNewsletter,
    *,
    dashboard_url: str | None = None,
    sender: str = "",
    recipient: str = "",
    expand_events: bool = False,
) -> bytes:
    stem = f"rased-weekly-{digest.port_cd}-{digest.week_start}"
    png = render_png(digest, expand_events=expand_events)
    output = BytesIO()
    with zipfile.ZipFile(output, "w", compression=zipfile.ZIP_DEFLATED) as archive:
        archive.writestr(f"{stem}.png", png)
        archive.writestr(f"{stem}.svg", render_svg(digest, expand_events=expand_events))
        archive.writestr(f"{stem}.html", render_email_html(digest, dashboard_url=dashboard_url))
        archive.writestr(f"{stem}.txt", render_plain_text(digest, dashboard_url=dashboard_url))
        archive.writestr(f"{stem}.json", render_json(digest))
        archive.writestr(
            f"{stem}.eml",
            render_eml(
                digest,
                dashboard_url=dashboard_url,
                sender=sender,
                recipient=recipient,
                png_data=png,
            ),
        )
    return output.getvalue()


ExportFormat = Literal["json", "svg", "png", "html", "eml", "zip"]


def render_export(
    digest: WeeklyNewsletter,
    report_format: ExportFormat,
    *,
    dashboard_url: str | None = None,
    sender: str = "",
    recipient: str = "",
) -> tuple[bytes, str, str]:
    stem = f"rased-weekly-{digest.port_cd}-{digest.week_start}"
    if report_format == "json":
        return render_json(digest), "application/json; charset=utf-8", f"{stem}.json"
    if report_format == "svg":
        return render_svg(digest), "image/svg+xml; charset=utf-8", f"{stem}.svg"
    if report_format == "png":
        return render_png(digest), "image/png", f"{stem}.png"
    if report_format == "html":
        return render_email_html(digest, dashboard_url=dashboard_url).encode("utf-8"), "text/html; charset=utf-8", f"{stem}.html"
    if report_format == "eml":
        return render_eml(
            digest,
            dashboard_url=dashboard_url,
            sender=sender,
            recipient=recipient,
        ), "message/rfc822", f"{stem}.eml"
    return render_bundle(
        digest,
        dashboard_url=dashboard_url,
        sender=sender,
        recipient=recipient,
    ), "application/zip", f"{stem}.zip"
