"""Excel export for the generated monthly shift roster.

Mirrors the styling conventions of app.services.event_reports (teal theme,
RTL support for Arabic, frozen header/leading columns) so QMO exports look
consistent with the rest of Rased's reports.
"""
from __future__ import annotations

from datetime import date as date_cls, datetime, timedelta, timezone
from io import BytesIO
from typing import Any, Literal

from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter

from .roster import roster_row_sort_key

ReportLanguage = Literal["ar", "en"]

_AR_DAYS_SHORT = ("اث", "ثل", "أر", "خم", "جم", "سب", "أح")  # Mon..Sun
_EN_DAYS_SHORT = ("Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun")

_CODE_FILL = {
    "D": "FFE9C6",
    "S": "D6E4FF",
    "N": "E3D6FF",
    "REST": "EDEDED",
}

# Stable per-job-family color, assigned by order of first appearance --
# mirrors the same palette-by-appearance logic used in the on-screen roster
# table (QmoShiftRosterTable.tsx's FAMILY_PALETTE) so the export matches
# what the user sees on screen. job_family is free text (see
# QMORosterRule.job_family), so this can't be a fixed lookup.
_FAMILY_FILLS = [
    "FDEBD3", "D6EAF8", "E8DAEF", "D5F5E3",
    "FADBD8", "D6DBDF", "FCF3CF", "FADCE8",
]


def _family_color_map(rows: list[dict[str, Any]]) -> dict[str, str]:
    colors: dict[str, str] = {}
    for row in rows:
        family = row["jobFamily"]
        if family not in colors:
            colors[family] = _FAMILY_FILLS[len(colors) % len(_FAMILY_FILLS)]
    return colors

_TEAL = "07545E"
_TEAL_DARK = "063B43"
_TEAL_SOFT = "DDEFF1"
_BORDER_COLOR = "BCD4D7"
_WARN_FILL = "FBE0E0"


def _labels(lang: ReportLanguage) -> dict[str, str]:
    if lang == "ar":
        return {
            "title": "جدول المناوبات الشهري",
            "port": "المنفذ",
            "month": "الشهر",
            "generated": "تاريخ الإنشاء",
            "employees": "عدد الموظفين",
            "warnings": "تنبيهات النقص",
            "employee": "الموظف",
            "jobFamily": "العائلة الوظيفية",
            "laneType": "نوع المسار",
            "assignedShift": "المناوبة",
            "warnJobFamily": "العائلة الوظيفية",
            "warnLaneType": "نوع المسار",
            "warnShift": "المناوبة",
            "warnDate": "التاريخ",
            "warnRequired": "المطلوب",
            "warnAvailable": "المتاح",
            "warnGap": "النقص",
            "warningsSheet": "تنبيهات النقص",
            "rosterSheet": "الجدول",
            "cargo": "شاحنات",
            "passenger": "مسافرون",
        }
    return {
        "title": "Monthly Shift Roster",
        "port": "Port",
        "month": "Month",
        "generated": "Generated at",
        "employees": "Employees",
        "warnings": "Coverage warnings",
        "employee": "Employee",
        "jobFamily": "Job family",
        "laneType": "Lane type",
        "assignedShift": "Shift",
        "warnJobFamily": "Job family",
        "warnLaneType": "Lane type",
        "warnShift": "Shift",
        "warnDate": "Date",
        "warnRequired": "Required",
        "warnAvailable": "Available",
        "warnGap": "Gap",
        "warningsSheet": "Coverage warnings",
        "rosterSheet": "Roster",
        "cargo": "Cargo",
        "passenger": "Passenger",
    }


def _shift_label(shift_num: int, shift_hours: dict, lang: ReportLanguage) -> str:
    if shift_num == 0:
        return "متغيرة حسب اليوم" if lang == "ar" else "Varies by day"
    code = {1: "D", 2: "S", 3: "N"}.get(shift_num, str(shift_num))
    hours = shift_hours.get(str(shift_num))
    if not hours:
        return code
    return f"{code} ({hours['start']:02d}:00-{hours['end']:02d}:00)"


def _lane_type_label(lane_type: str, labels: dict[str, str]) -> str:
    key = lane_type.strip().lower()
    if key == "cargo":
        return labels["cargo"]
    if key == "passenger":
        return labels["passenger"]
    return lane_type


def _calendar_cell(row: dict[str, Any], days: list[str], index: int, shift_hours: dict) -> str:
    status = row.get("cellStatuses", {}).get(days[index])
    if isinstance(status, str) and status.startswith("OVERLAP:"):
        _, start, end = status.split(":", 2)
        return f"{int(start):02d}:00-{int(end):02d}:00"
    if status == "COMP_REST":
        return "CR"
    code = row["cells"].get(days[index], "")
    if code == "REST":
        ordinal = row.get("restDayOrdinals", {}).get(days[index])
        return str(ordinal) if isinstance(ordinal, int) and ordinal > 0 else "R"
    shift_number = {"D": "1", "S": "2", "N": "3"}.get(code)
    hours = shift_hours.get(shift_number) if shift_number else None
    value = f"{hours['start']:02d}:00" if hours else code
    if isinstance(status, str) and status.startswith("OVERTIME:"):
        return f"{value} + OT{status.split(':', 1)[1]}"
    return f"{value}*" if status == "RECALLED" else value


def build_roster_xlsx(
    *,
    grid: dict[str, Any],
    port_name: str,
    month: str,
    lang: ReportLanguage,
) -> bytes:
    labels = _labels(lang)
    rtl = lang == "ar"
    day_short = _AR_DAYS_SHORT if lang == "ar" else _EN_DAYS_SHORT

    days: list[str] = grid["days"]
    rows: list[dict[str, Any]] = sorted(
        grid["rows"], key=roster_row_sort_key
    )
    warnings: list[dict[str, Any]] = grid.get("warnings", [])
    shift_hours = grid.get("shiftHours", {})

    wb = Workbook()
    ws = wb.active
    ws.title = labels["rosterSheet"][:31]
    ws.sheet_view.rightToLeft = rtl

    leading_cols = 4  # Employee, Job family, Lane type, Assigned shift
    total_cols = leading_cols + len(days)

    ws.merge_cells(start_row=1, start_column=1, end_row=1, end_column=total_cols)
    ws.cell(row=1, column=1, value=labels["title"])
    ws.cell(row=1, column=1).fill = PatternFill("solid", fgColor=_TEAL_DARK)
    ws.cell(row=1, column=1).font = Font(color="FFFFFF", bold=True, size=18)
    ws.cell(row=1, column=1).alignment = Alignment(
        horizontal="right" if rtl else "left", vertical="center"
    )
    ws.row_dimensions[1].height = 34

    riyadh_tz = timezone(timedelta(hours=3))
    generated = datetime.now(riyadh_tz).strftime("%Y-%m-%d %H:%M (UTC+3)")
    info_rows = [
        f'{labels["port"]}: {port_name}    {labels["month"]}: {month}',
        f'{labels["employees"]}: {len(rows)}    {labels["warnings"]}: {len(warnings)}',
        f'{labels["generated"]}: {generated}',
    ]
    for offset, text in enumerate(info_rows, start=2):
        ws.merge_cells(start_row=offset, start_column=1, end_row=offset, end_column=total_cols)
        cell = ws.cell(row=offset, column=1, value=text)
        cell.font = Font(color="35535A", size=10, bold=offset == 2)
        cell.alignment = Alignment(horizontal="right" if rtl else "left")

    header_row = 6
    thin = Side(style="thin", color=_BORDER_COLOR)
    headers = [labels["employee"], labels["jobFamily"], labels["laneType"], labels["assignedShift"]]
    for col_index, header in enumerate(headers, start=1):
        cell = ws.cell(row=header_row, column=col_index, value=header)
        cell.fill = PatternFill("solid", fgColor=_TEAL)
        cell.font = Font(color="FFFFFF", bold=True, size=10)
        cell.alignment = Alignment(horizontal="right" if rtl else "left", vertical="center", wrap_text=True)
        cell.border = Border(bottom=thin)

    for day_index, day in enumerate(days):
        col = leading_cols + 1 + day_index
        try:
            weekday = day_short[date_cls.fromisoformat(day).weekday()]
        except ValueError:
            weekday = ""
        cell = ws.cell(row=header_row, column=col, value=f"{weekday}\n{day[-2:]}")
        cell.fill = PatternFill("solid", fgColor=_TEAL)
        cell.font = Font(color="FFFFFF", bold=True, size=9)
        cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
        cell.border = Border(bottom=thin)
    ws.row_dimensions[header_row].height = 30

    family_colors = _family_color_map(rows)
    thick = Side(style="thick", color=_TEAL)

    for row_offset, row in enumerate(rows):
        r = header_row + 1 + row_offset
        is_new_group = row_offset == 0 or rows[row_offset - 1]["jobFamily"] != row["jobFamily"]
        family_fill = family_colors[row["jobFamily"]]
        values = [
            row["employeeCode"],
            row["jobFamily"],
            _lane_type_label(row["laneType"], labels),
            _shift_label(row["assignedShift"], shift_hours, lang),
        ]
        for col_index, value in enumerate(values, start=1):
            cell = ws.cell(row=r, column=col_index, value=value)
            cell.font = Font(color="17353C", size=10)
            cell.alignment = Alignment(horizontal="right" if rtl else "left", vertical="center")
            # Job-family column gets the group's color; every leading column
            # gets a thicker top border at the start of a new family group,
            # so groups stay visually separated even without merged cells.
            cell.border = Border(
                bottom=thin,
                top=thick if is_new_group else None,
                left=Side(style="thick", color=family_fill) if col_index == 1 else None,
            )
            if col_index == 2:
                cell.fill = PatternFill("solid", fgColor=family_fill)

        for day_index, day in enumerate(days):
            col = leading_cols + 1 + day_index
            code = row["cells"].get(day, "")
            cell = ws.cell(row=r, column=col, value=_calendar_cell(row, days, day_index, shift_hours))
            fill_color = _CODE_FILL.get(code)
            if fill_color:
                cell.fill = PatternFill("solid", fgColor=fill_color)
            cell.font = Font(color="17353C", size=9, bold=code not in ("REST", ""))
            cell.alignment = Alignment(horizontal="center", vertical="center")
            cell.border = Border(bottom=thin, top=thick if is_new_group else None)

    ws.column_dimensions[get_column_letter(1)].width = 30
    ws.column_dimensions[get_column_letter(2)].width = 22
    ws.column_dimensions[get_column_letter(3)].width = 14
    ws.column_dimensions[get_column_letter(4)].width = 18
    for day_index in range(len(days)):
        ws.column_dimensions[get_column_letter(leading_cols + 1 + day_index)].width = 6

    freeze_col = get_column_letter(leading_cols + 1)
    ws.freeze_panes = f"{freeze_col}{header_row + 1}"
    ws.print_title_rows = f"1:{header_row}"
    ws.page_setup.orientation = "landscape"
    ws.page_setup.fitToWidth = 1
    ws.page_setup.fitToHeight = 0
    ws.sheet_properties.pageSetUpPr.fitToPage = True

    if warnings:
        ws2 = wb.create_sheet(labels["warningsSheet"][:31])
        ws2.sheet_view.rightToLeft = rtl
        warn_headers = [
            labels["warnJobFamily"], labels["warnShift"], labels["warnDate"],
            labels["warnRequired"], labels["warnAvailable"], labels["warnGap"],
        ]
        for col_index, header in enumerate(warn_headers, start=1):
            cell = ws2.cell(row=1, column=col_index, value=header)
            cell.fill = PatternFill("solid", fgColor=_TEAL)
            cell.font = Font(color="FFFFFF", bold=True, size=10)
            cell.alignment = Alignment(horizontal="right" if rtl else "left", vertical="center")

        sorted_warnings = sorted(warnings, key=lambda w: (w["jobFamily"], w["shift"], w["date"]))
        for row_offset, w in enumerate(sorted_warnings, start=2):
            values = [w["jobFamily"], w["shift"], w["date"], w["required"], w["available"], w["gap"]]
            for col_index, value in enumerate(values, start=1):
                cell = ws2.cell(row=row_offset, column=col_index, value=value)
                cell.font = Font(color="17353C", size=10)
                cell.alignment = Alignment(horizontal="right" if rtl else "left")
                if col_index == 6:
                    cell.fill = PatternFill("solid", fgColor=_WARN_FILL)
        for index, width in enumerate((26, 10, 14, 12, 12, 10), start=1):
            ws2.column_dimensions[get_column_letter(index)].width = width
        ws2.freeze_panes = "A2"

    output = BytesIO()
    wb.save(output)
    return output.getvalue()
