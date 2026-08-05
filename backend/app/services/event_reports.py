"""Presentation-ready Excel and PDF exports for port events."""
from __future__ import annotations

from datetime import date, datetime, timedelta, timezone
from io import BytesIO
from pathlib import Path
from typing import Literal

import arabic_reshaper
from bidi.algorithm import get_display
from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4, landscape
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen import canvas

ReportLanguage = Literal["ar", "en"]

_ASSET_DIR = Path(__file__).resolve().parents[1] / "assets" / "fonts"
_FONT_REGULAR = _ASSET_DIR / "NotoSansArabic-Regular.ttf"
_FONT_BOLD = _ASSET_DIR / "NotoSansArabic-Bold.ttf"
_PDF_FONT = "RasedNotoArabic"
_PDF_FONT_BOLD = "RasedNotoArabicBold"

_AR_DAYS = (
    "\u0627\u0644\u0627\u062b\u0646\u064a\u0646",
    "\u0627\u0644\u062b\u0644\u0627\u062b\u0627\u0621",
    "\u0627\u0644\u0623\u0631\u0628\u0639\u0627\u0621",
    "\u0627\u0644\u062e\u0645\u064a\u0633",
    "\u0627\u0644\u062c\u0645\u0639\u0629",
    "\u0627\u0644\u0633\u0628\u062a",
    "\u0627\u0644\u0623\u062d\u062f",
)
_EN_DAYS = ("Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday")


def _labels(lang: ReportLanguage) -> dict[str, str]:
    if lang == "ar":
        return {
            "title": "\u062a\u0642\u0631\u064a\u0631 \u0627\u0644\u0623\u062d\u062f\u0627\u062b",
            "port": "\u0627\u0644\u0645\u0646\u0641\u0630",
            "period": "\u0627\u0644\u0641\u062a\u0631\u0629",
            "generated": "\u062a\u0627\u0631\u064a\u062e \u0627\u0644\u0625\u0646\u0634\u0627\u0621",
            "count": "\u0639\u062f\u062f \u0627\u0644\u0623\u062d\u062f\u0627\u062b",
            "date": "\u0627\u0644\u062a\u0627\u0631\u064a\u062e",
            "day": "\u0627\u0644\u064a\u0648\u0645",
            "event": "\u0627\u0644\u062d\u062f\u062b",
            "country": "\u0627\u0644\u062f\u0648\u0644\u0629",
            "type": "\u0627\u0644\u0646\u0648\u0639",
            "behavior": "\u0627\u0644\u0646\u0645\u0637",
            "category": "\u0627\u0644\u062a\u0635\u0646\u064a\u0641",
            "page": "\u0635\u0641\u062d\u0629",
        }
    return {
        "title": "Events report",
        "port": "Port",
        "period": "Period",
        "generated": "Generated at",
        "count": "Events",
        "date": "Date",
        "day": "Day",
        "event": "Event",
        "country": "Country",
        "type": "Type",
        "behavior": "Pattern",
        "category": "Category",
        "page": "Page",
    }


def _event_rows(events: list[dict], lang: ReportLanguage) -> list[list[str]]:
    rows: list[list[str]] = []
    days = _AR_DAYS if lang == "ar" else _EN_DAYS
    for event in events:
        date_value = str(event.get("date") or "")
        try:
            day_value = days[date.fromisoformat(date_value).weekday()]
        except ValueError:
            day_value = ""
        if lang == "ar":
            name = str(event.get("name_ar") or event.get("name") or "")
            country = str(event.get("country_ar") or event.get("country") or "")
            event_type = str(event.get("type_ar") or event.get("type") or "")
            behavior = str(event.get("behavior_ar") or event.get("behavior") or "")
            category = str(event.get("category_ar") or event.get("category") or "")
        else:
            name = str(event.get("name") or event.get("name_ar") or "")
            country = str(event.get("country") or event.get("country_ar") or "")
            event_type = str(event.get("type") or event.get("type_ar") or "")
            behavior = str(event.get("behavior") or event.get("behavior_ar") or "")
            category = str(event.get("category") or event.get("category_ar") or "")
        rows.append([date_value, day_value, name, country, event_type, behavior, category])
    return rows


def build_events_xlsx(
    *,
    events: list[dict],
    port_name: str,
    period_label: str,
    lang: ReportLanguage,
) -> bytes:
    labels = _labels(lang)
    headers = [labels[key] for key in ("date", "day", "event", "country", "type", "behavior", "category")]
    rows = _event_rows(events, lang)
    wb = Workbook()
    ws = wb.active
    ws.title = labels["title"][:31]
    ws.sheet_view.rightToLeft = lang == "ar"
    ws.freeze_panes = "A7"
    ws.merge_cells("A1:G1")
    ws["A1"] = labels["title"]
    ws["A2"] = f'{labels["port"]}: {port_name}'
    ws["A3"] = f'{labels["period"]}: {period_label}'
    riyadh_timezone = timezone(timedelta(hours=3))
    generated = datetime.now(riyadh_timezone).strftime("%Y-%m-%d %H:%M (UTC+3)")
    ws["A4"] = f'{labels["generated"]}: {generated}'
    ws["F4"] = f'{labels["count"]}: {len(rows)}'

    teal = "07545E"
    teal_dark = "063B43"
    teal_soft = "DDEFF1"
    border_color = "BCD4D7"
    ws["A1"].fill = PatternFill("solid", fgColor=teal_dark)
    ws["A1"].font = Font(color="FFFFFF", bold=True, size=18)
    ws["A1"].alignment = Alignment(horizontal="right" if lang == "ar" else "left", vertical="center")
    ws.row_dimensions[1].height = 34

    for row_index in range(2, 5):
        for cell in ws[row_index]:
            cell.font = Font(color="35535A", size=10, bold=row_index == 2)
            cell.alignment = Alignment(horizontal="right" if lang == "ar" else "left")

    thin = Side(style="thin", color=border_color)
    for col_index, header in enumerate(headers, start=1):
        cell = ws.cell(row=6, column=col_index, value=header)
        cell.fill = PatternFill("solid", fgColor=teal)
        cell.font = Font(color="FFFFFF", bold=True, size=10)
        cell.alignment = Alignment(horizontal="right" if lang == "ar" else "left", vertical="center")
        cell.border = Border(bottom=thin)
    ws.row_dimensions[6].height = 26

    for row_index, row in enumerate(rows, start=7):
        for col_index, value in enumerate(row, start=1):
            cell = ws.cell(row=row_index, column=col_index, value=value)
            if row_index % 2 == 0:
                cell.fill = PatternFill("solid", fgColor=teal_soft)
            cell.font = Font(color="17353C", size=10)
            cell.alignment = Alignment(
                horizontal="right" if lang == "ar" else "left",
                vertical="top",
                wrap_text=True,
            )
            cell.border = Border(bottom=thin)
        ws.row_dimensions[row_index].height = 34

    widths = (14, 15, 46, 20, 18, 20, 22)
    for index, width in enumerate(widths, start=1):
        ws.column_dimensions[get_column_letter(index)].width = width
    ws.auto_filter.ref = f"A6:G{max(6, 6 + len(rows))}"
    ws.print_title_rows = "1:6"
    ws.page_setup.orientation = "landscape"
    ws.page_setup.fitToWidth = 1
    ws.page_setup.fitToHeight = 0
    ws.sheet_properties.pageSetUpPr.fitToPage = True
    ws.oddFooter.center.text = "Rased"

    output = BytesIO()
    wb.save(output)
    return output.getvalue()


def _register_pdf_fonts() -> None:
    if _PDF_FONT not in pdfmetrics.getRegisteredFontNames():
        pdfmetrics.registerFont(TTFont(_PDF_FONT, str(_FONT_REGULAR)))
    if _PDF_FONT_BOLD not in pdfmetrics.getRegisteredFontNames():
        pdfmetrics.registerFont(TTFont(_PDF_FONT_BOLD, str(_FONT_BOLD)))


def _has_arabic(value: str) -> bool:
    return any("\u0600" <= char <= "\u06ff" for char in value)


def _pdf_text(value: object, lang: ReportLanguage) -> str:
    text = str(value or "")
    if lang == "ar" or _has_arabic(text):
        return get_display(arabic_reshaper.reshape(text))
    return text


def _clip_text(value: str, max_chars: int) -> str:
    value = " ".join(value.split())
    if len(value) <= max_chars:
        return value
    return value[: max(1, max_chars - 1)].rstrip() + "\u2026"


def _split_event_title(value: str, max_chars: int = 44) -> list[str]:
    words = " ".join(value.split()).split(" ")
    lines: list[str] = []
    current = ""
    for word in words:
        candidate = f"{current} {word}".strip()
        if current and len(candidate) > max_chars:
            lines.append(current)
            current = word
        else:
            current = candidate
    if current:
        lines.append(current)
    if len(lines) > 2:
        lines = [lines[0], _clip_text(" ".join(lines[1:]), max_chars)]
    return lines or [""]


def build_events_pdf(
    *,
    events: list[dict],
    port_name: str,
    period_label: str,
    lang: ReportLanguage,
) -> bytes:
    _register_pdf_fonts()
    labels = _labels(lang)
    rows = _event_rows(events, lang)
    output = BytesIO()
    page_size = landscape(A4)
    pdf = canvas.Canvas(output, pagesize=page_size, pageCompression=1)
    width, height = page_size
    margin = 30
    table_x = margin
    columns = (72, 68, 244, 88, 82, 90, 94)
    headers = [labels[key] for key in ("date", "day", "event", "country", "type", "behavior", "category")]
    if lang == "ar":
        columns = tuple(reversed(columns))
        headers = list(reversed(headers))
    row_height = 38
    header_height = 27
    page_number = 0

    def draw_page_header() -> float:
        nonlocal page_number
        page_number += 1
        pdf.setFillColor(colors.HexColor("#063B43"))
        pdf.rect(0, height - 88, width, 88, stroke=0, fill=1)
        pdf.setFont(_PDF_FONT_BOLD, 19)
        pdf.setFillColor(colors.white)
        title = _pdf_text(labels["title"], lang)
        if lang == "ar":
            pdf.drawRightString(width - margin, height - 34, title)
        else:
            pdf.drawString(margin, height - 34, title)
        pdf.setFont(_PDF_FONT, 9.5)
        info = f'{labels["port"]}: {port_name}  |  {labels["period"]}: {period_label}  |  {labels["count"]}: {len(rows)}'
        info = _pdf_text(info, lang)
        if lang == "ar":
            pdf.drawRightString(width - margin, height - 60, info)
        else:
            pdf.drawString(margin, height - 60, info)
        return height - 105

    def draw_table_header(y: float) -> float:
        pdf.setFillColor(colors.HexColor("#07545E"))
        pdf.rect(table_x, y - header_height, sum(columns), header_height, stroke=0, fill=1)
        pdf.setFont(_PDF_FONT_BOLD, 8.5)
        pdf.setFillColor(colors.white)
        x = table_x
        for header, col_width in zip(headers, columns):
            rendered = _pdf_text(header, lang)
            if lang == "ar":
                pdf.drawRightString(x + col_width - 6, y - 18, rendered)
            else:
                pdf.drawString(x + 6, y - 18, rendered)
            x += col_width
        return y - header_height

    y = draw_table_header(draw_page_header())
    for row_index, source_row in enumerate(rows):
        row = list(reversed(source_row)) if lang == "ar" else source_row
        if y - row_height < 40:
            pdf.setFont(_PDF_FONT, 8)
            pdf.setFillColor(colors.HexColor("#536B78"))
            pdf.drawCentredString(width / 2, 20, f'{_pdf_text(labels["page"], lang)} {page_number}')
            pdf.showPage()
            y = draw_table_header(draw_page_header())

        pdf.setFillColor(colors.HexColor("#F2F8F8" if row_index % 2 else "#FFFFFF"))
        pdf.rect(table_x, y - row_height, sum(columns), row_height, stroke=0, fill=1)
        pdf.setStrokeColor(colors.HexColor("#C6DADC"))
        pdf.line(table_x, y - row_height, table_x + sum(columns), y - row_height)
        pdf.setFont(_PDF_FONT, 7.8)
        pdf.setFillColor(colors.HexColor("#17353C"))
        x = table_x
        char_limits = (14, 14, 46, 18, 18, 20, 22)
        if lang == "ar":
            char_limits = tuple(reversed(char_limits))
        event_index = 4 if lang == "ar" else 2
        for cell_index, (value, col_width, char_limit) in enumerate(zip(row, columns, char_limits)):
            lines = _split_event_title(str(value), char_limit) if cell_index == event_index else [_clip_text(str(value), char_limit)]
            for line_index, line in enumerate(lines):
                rendered = _pdf_text(line, lang)
                baseline = y - 16 - (line_index * 11)
                if lang == "ar":
                    pdf.drawRightString(x + col_width - 5, baseline, rendered)
                else:
                    pdf.drawString(x + 5, baseline, rendered)
            x += col_width
        y -= row_height

    pdf.setFont(_PDF_FONT, 8)
    pdf.setFillColor(colors.HexColor("#536B78"))
    pdf.drawCentredString(width / 2, 20, f'{_pdf_text(labels["page"], lang)} {page_number}')
    pdf.save()
    return output.getvalue()
