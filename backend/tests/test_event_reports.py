from io import BytesIO

from openpyxl import load_workbook

from app.services.event_reports import build_events_pdf, build_events_xlsx


SAMPLE_EVENTS = [
    {
        "date": "2026-08-06",
        "country": "KSA",
        "name": "School holiday",
        "type": "Major",
        "behavior": "Seasonal",
        "category": "Education",
        "country_ar": "السعودية",
        "name_ar": "إجازة مدرسية",
        "type_ar": "رئيسي",
        "behavior_ar": "موسمي",
        "category_ar": "تعليم",
    },
]


def test_events_xlsx_is_rtl_and_contains_localized_rows():
    content = build_events_xlsx(
        events=SAMPLE_EVENTS,
        port_name="الرقعي",
        period_label="2026-08-06",
        lang="ar",
    )

    assert content.startswith(b"PK")
    workbook = load_workbook(BytesIO(content))
    sheet = workbook.active
    assert sheet.sheet_view.rightToLeft is True
    assert sheet["F4"].value == "\u0639\u062f\u062f \u0627\u0644\u0623\u062d\u062f\u0627\u062b: 1"
    assert sheet["A1"].value == "تقرير الأحداث"
    assert sheet["C7"].value == "إجازة مدرسية"
    assert sheet.auto_filter.ref == "A6:G7"


def test_events_pdf_is_a_nonempty_pdf():
    content = build_events_pdf(
        events=SAMPLE_EVENTS,
        port_name="الرقعي",
        period_label="2026-08-06",
        lang="ar",
    )

    assert content.startswith(b"%PDF-")
    assert content.rstrip().endswith(b"%%EOF")
    assert len(content) > 10_000
