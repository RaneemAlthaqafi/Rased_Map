"""Mu'een v2 — read-only QMO resource assistant.

Architecture (hybrid, tool-first):

1. Validate the request — selected_port_code, date, message, language.
2. Classify intent deterministically (LLM is never allowed to bypass scope).
3. Run the appropriate deterministic QMO tool (port-scoped, never cross-port).
4. Compose the LLM prompt: system instructions + selected-port context +
   structured tool result + short conversation memory. No raw CSVs, no other
   ports, no personal data.
5. Generate the Arabic-first answer via the local LLM (vLLM / Qwen) only
   when configured. The LLM rewrites wording; it does not produce numbers.
6. Post-validate the LLM output — every number it emits must already exist
   in the tool result, no other port may be referenced, and the answer must
   stay in QMO resource scope. If validation fails, fall back to the
   deterministic draft.
7. Audit — log request metadata, intent, tool used, evidence count, model,
   pinned revision, fallback usage. No raw personal data, no row payloads.

Numbers come from :mod:`app.services.qmo_tools` exclusively. The LLM is a
language layer, never a calculator.
"""
from __future__ import annotations

import logging
import re
from dataclasses import dataclass
from typing import Iterable

from ..config import QMO_ASSISTANT_ENABLED
from . import qmo_llm_client, qmo_rag, qmo_store, qmo_tools

ASSISTANT_NAME = "مُعين"
SUBTITLE = "مساعد راصد الذكي لتوزيع الموارد"
SOURCE = "qmo_resource_tools"

_LOG = logging.getLogger("rased.qmo_assistant")
_ARABIC_RE = re.compile(r"[\u0600-\u06FF]")
_NON_WORD_RE = re.compile(r"[^0-9A-Za-z\u0621-\u064A]+")

_PORT_ALIASES: dict[int, tuple[str, ...]] = {
    95: ("الحديثة", "حديثة", "al-haditha", "al haditha", "haditha"),
    90: ("جديدة عرعر", "عرعر", "jadidat arar", "jadidah arar", "arar"),
    54: ("الدرة", "درة", "al-durra", "al durra", "durra"),
    51: ("حالة عمار", "حاله عمار", "halat ammar", "halet ammar", "hala ammar"),
    35: ("الرقعي", "رقعي", "al-raqi", "al raqi", "raqi"),
    44: ("الخفجي", "خفجي", "al-khafji", "al khafji", "khafji"),
    83: ("جسر الملك فهد", "king fahd causeway", "king fahad causeway", "causeway"),
    41: ("سلوى", "salwa"),
    31: ("البطحاء", "بطحاء", "al-batha", "al batha", "batha"),
    48: ("الربع الخالي", "ربع الخالي", "rub al khali", "rub' al khali", "empty quarter"),
    66: ("الوديعة", "وديعة", "al-wadiah", "al wadiah", "wadiah"),
}

_PORT_NAMES_AR: dict[int, str] = {
    95: "الحديثة",
    90: "جديدة عرعر",
    54: "الدرة",
    51: "حالة عمار",
    35: "الرقعي",
    44: "الخفجي",
    83: "جسر الملك فهد",
    41: "سلوى",
    31: "البطحاء",
    48: "الربع الخالي",
    66: "الوديعة",
}

_DIRECTION_AR = {
    "arrival": "قدوم",
    "inbound": "قدوم",
    "in": "قدوم",
    "import": "استيراد",
    "departure": "مغادرة",
    "outbound": "مغادرة",
    "out": "مغادرة",
    "export": "تصدير",
}

_LANE_TYPE_AR = {
    "cargo": "شحن",
    "truck": "شحن",
    "trucks": "شحن",
    "passenger": "ركاب",
    "passenger vehicles": "ركاب",
    "passenger_car": "ركاب",
    "passenger car": "ركاب",
}

_PROCEDURE_AR = {
    "passport": "الجوازات",
    "passport registration": "تسجيل الجوازات",
    "registration": "تسجيل المركبات",
    "vehicle registration": "تسجيل المركبات",
    "x-ray": "الأشعة",
    "xray": "الأشعة",
    "manual inspection": "التفتيش اليدوي",
    "inspection": "التفتيش",
    "inspection k9": "التفتيش الأمني K9",
    "sorting": "الفرز",
    "clearance": "الفسح",
    "insurance": "التأمين",
    "appointment": "حجز موعد",
    "tracking sealing": "التتبع والتختيم",
}

_STATUS_AR = {
    "high": "مرتفع",
    "medium": "متوسط",
    "low": "منخفض",
    "critical": "حرجة",
    "attention": "متابعة",
    "stable": "مستقرة",
    "empty": "لا توجد خطة",
    "unknown": "غير معروف",
}

_ALLOWED_TERMS = (
    "resource",
    "resources",
    "lane",
    "lanes",
    "employee",
    "employees",
    "staff",
    "shift",
    "current",
    "recommended",
    "shortage",
    "gap",
    "gaps",
    "stable",
    "attention",
    "critical",
    "status",
    "utilization",
    "wait",
    "qmo",
    "موارد",
    "الموارد",
    "مسار",
    "مسارات",
    "موظف",
    "موظفين",
    "الموظفين",
    "مناوبة",
    "المناوبة",
    "شفت",
    "وردية",
    "الحالي",
    "حالية",
    "المقترح",
    "المقترحة",
    "احتياج",
    "نحتاج",
    "نقص",
    "فجوة",
    "فرق",
    "مستقر",
    "مستقرة",
    "متابعة",
    "حرج",
    "حرجة",
    "critical",
    "حالة",
    "الوضع",
    "ملخص",
    "منفذ",
)

_OUT_OF_SCOPE_TERMS = (
    "weather",
    "طقس",
    "forecast",
    "prediction",
    "traffic",
    "volume",
    "زحمة",
    "حركة",
    "توقع",
    "password",
    "login",
    "user",
    "اسماء الموظفين",
    "أسماء الموظفين",
    "بيانات شخصية",
    "delete",
    "remove",
    "update",
    "upload",
    "write",
    "deploy",
    "docker",
    "production",
    "git",
    "احذف",
    "امسح",
    "عدّل",
    "عدل",
    "غيّر",
    "غير",
    "ارفع",
    "انشر",
    "شغل",
    "انتاج",
    "الإنتاج",
)

_ALL_PORTS_TERMS = (
    "all ports",
    "every port",
    "other ports",
    "another port",
    "كل المنافذ",
    "جميع المنافذ",
    "باقي المنافذ",
    "منافذ أخرى",
    "منفذ آخر",
)


_GREETING_TERMS = (
    "hello",
    "hi",
    "hey",
    "السلام",
    "هلا",
    "اهلا",
    "مرحبا",
)

_HELP_TERMS = (
    "what can you do",
    "help",
    "capabilities",
    "examples",
    "وش تقدر",
    "ايش تقدر",
    "وش اقدر اسال",
    "ساعدني",
    "امثله",
    "أمثلة",
)

_THANKS_TERMS = (
    "thanks",
    "thank you",
    "appreciate it",
    "شكرا",
    "شكرًا",
    "مشكور",
    "يعطيك العافية",
    "الله يعافيك",
)

_IDENTITY_TERMS = (
    "who are you",
    "what are you",
    "your name",
    "من انت",
    "من أنت",
    "مين انت",
    "مين أنت",
    "وش اسمك",
    "ايش اسمك",
)

_WELLBEING_TERMS = (
    "how are you",
    "how's it going",
    "whats up",
    "what's up",
    "كيفك",
    "كيف حالك",
    "اخبارك",
    "أخبارك",
    "علومك",
)

_CASUAL_ACK_TERMS = (
    "ok",
    "okay",
    "great",
    "nice",
    "تمام",
    "حلو",
    "زين",
    "اوكي",
    "أوكي",
)

_VAGUE_RESOURCE_TERMS = (
    "summary",
    "quick",
    "brief",
    "overview",
    "status",
    "situation",
    "problem",
    "issue",
    "risk",
    "priority",
    "action",
    "recommend",
    "recommendation",
    "rank",
    "compare",
    "plan",
    "best action",
    "bottleneck",
    "worst",
    "highest",
    "more",
    "enough",
    "ready",
    "healthy",
    "ok",
    "رتب",
    "رتّب",
    "قارن",
    "خطة",
    "الخطة",
    "تصرف",
    "زبدة",
    "الخلاصة",
    "مختصر",
    "ملخص",
    "الوضع",
    "الحالة",
    "كيف",
    "وين",
    "المشكلة",
    "المشاكل",
    "الخطر",
    "الأولوية",
    "الاولوية",
    "الأولويات",
    "التوصية",
    "ننصح",
    "اسوي",
    "نسوي",
    "جاهز",
    "كافي",
    "يكفي",
    "ازيد",
    "نزيد",
    "اعلى",
    "اكثر",
)

_SHIFT_TERMS = {
    "1": (
        "shift 1",
        "first shift",
        "morning",
        "صباح",
        "الصباح",
        "الصباحية",
        "اول",
        "الأولى",
        "الاولى",
        "الشفت الاول",
        "المناوبة الاولى",
    ),
    "2": (
        "shift 2",
        "second shift",
        "evening",
        "مساء",
        "المساء",
        "المسائية",
        "ثاني",
        "الثانية",
        "الشفت الثاني",
        "المناوبة الثانية",
    ),
    "3": (
        "shift 3",
        "third shift",
        "night",
        "late",
        "ليل",
        "الليل",
        "الليلية",
        "ثالث",
        "الثالثة",
        "الشفت الثالث",
        "المناوبة الثالثة",
    ),
}

_DIRECTION_TERMS = {
    "arrival": ("arrival", "inbound", "in", "import", "قدوم", "دخول", "وارد", "استيراد"),
    "departure": ("departure", "outbound", "out", "export", "مغادرة", "خروج", "صادر", "تصدير"),
}

_LANE_TYPE_TERMS = {
    "truck": ("truck", "trucks", "cargo", "شحن", "شاحنات", "الشاحنات", "بضائع"),
    "passenger": ("passenger", "passengers", "vehicle", "vehicles", "ركاب", "مسافرين", "سيارات", "مركبات"),
}

_PROCEDURE_TERMS = {
    "passport": ("passport", "passports", "jawazat", "جواز", "جوازات", "الجوازات"),
    "registration": ("registration", "vehicle registration", "تسجيل", "تسجيل المركبات", "مركبات"),
    "xray": ("x-ray", "xray", "scan", "اشعة", "الأشعة", "الاشعة"),
    "inspection": ("inspection", "manual inspection", "تفتيش", "التفتيش", "يدوي"),
    "sorting": ("sorting", "فرز", "الفرز"),
    "clearance": ("clearance", "customs", "فسح", "جمرك", "الجمارك"),
    "insurance": ("insurance", "تأمين", "تامين", "التامين"),
}


@dataclass(frozen=True)
class AssistantContext:
    lang: str
    port_code: int
    port_name: str
    date: str
    table: dict
    board: dict
    evidence: list[dict]
    focus_label: str | None = None


@dataclass(frozen=True)
class QueryFocus:
    rows: list[dict]
    label: str | None
    applied: bool


def answer_question(
    *,
    selected_port_code: int,
    date: str,
    message: str,
    language: str | None = None,
    history: list[dict] | None = None,
) -> dict:
    """Answer one QMO resource-management question for one selected port."""
    lang = _detect_language(message, language)
    port_name = qmo_store.qmo_port_name(selected_port_code) or str(selected_port_code)
    port_name = _display_port_name(selected_port_code, port_name, lang)

    if not QMO_ASSISTANT_ENABLED:
        return _unavailable(lang, port_name, selected_port_code, date)

    other_port = _mentioned_other_port(message, selected_port_code)
    if other_port is not None:
        answer = f"أنا حاليا مرتبط بمنفذ {port_name}. اختر المنفذ الآخر عشان أجاوب عليه."
        return _response(
            lang="ar",
            port_name=port_name,
            port_code=selected_port_code,
            date=date,
            answer=answer,
            refused=True,
        )

    if _asks_all_ports(message):
        return _refuse_scope(lang, port_name, selected_port_code, date)

    if _is_out_of_scope(message):
        return _refuse_out_of_scope(lang, port_name, selected_port_code, date)

    if not qmo_store.qmo_port_exists(selected_port_code):
        answer = (
            "لا تتوفر بيانات QMO موثوقة لهذا المنفذ حاليا."
            if lang == "ar"
            else "Trusted QMO data is not available for this selected port."
        )
        return _response(
            lang=lang,
            port_name=port_name,
            port_code=selected_port_code,
            date=date,
            answer=answer,
            refused=False,
        )

    table = qmo_store.get_resource_table(port_cd=selected_port_code, date=date)
    board = qmo_store.get_resource_board(port_cd=selected_port_code, date=date)
    if table.get("portName") and lang != "ar":
        port_name = str(table["portName"])
    else:
        port_name = _display_port_name(selected_port_code, str(table.get("portName") or port_name), lang)

    evidence = _flatten_evidence(table, selected_port_code, port_name, lang)
    if not table.get("hasQmoData") or not evidence:
        answer = (
            f"لا تتوفر بيانات موارد قابلة للإجابة لمنفذ {port_name} في التاريخ المحدد."
            if lang == "ar"
            else f"No answerable resource data is available for {port_name} on the selected date."
        )
        return _response(
            lang=lang,
            port_name=port_name,
            port_code=selected_port_code,
            date=str(table.get("date") or date),
            answer=answer,
        )

    ctx = AssistantContext(
        lang=lang,
        port_code=selected_port_code,
        port_name=port_name,
        date=str(table.get("date") or date),
        table=table,
        board=board,
        evidence=evidence,
    )

    # Step 2 — classify intent (deterministic; LLM may rephrase later).
    conversation = _conversation_context(history)
    analysis_message = _analysis_message(message, conversation)
    intent = _classify_intent(message)
    tool_name = _tool_for_intent(intent)

    # Steps 3 + 4 — run the deterministic answer for the intent (tool-first).
    result = _answer_by_intent(ctx, intent, analysis_message)
    # Stash intent for the LLM-enhance step and strip before returning.
    result["_intent"] = intent

    # Steps 5 + 6 — LLM rewrite + post-validation. Falls back to deterministic
    # answer whenever the LLM is unavailable or post-validation fails.
    result, llm_meta = _enhance_with_llm(ctx, message, result, conversation)

    # Step 7 — audit. No raw user text, no personal data, no row payloads.
    _audit(
        port_code=selected_port_code,
        date=ctx.date,
        intent=intent,
        result=result,
        llm_meta=llm_meta,
        tool_name=tool_name,
    )

    result.pop("_intent", None)
    return result


def _conversation_context(history: list[dict] | None) -> list[dict]:
    """Return a tiny, redacted conversation window for follow-up questions.

    The assistant remains selected-port scoped. This history is used only to
    resolve conversational references like "what about cargo?" or "and shift 2?"
    and to help the optional on-prem Qwen model keep tone coherent.
    """
    clean: list[dict] = []
    for item in (history or [])[-8:]:
        role = str(item.get("role") or "").strip()
        content = re.sub(r"\s+", " ", str(item.get("content") or "")).strip()
        if role not in {"assistant", "user"} or not content:
            continue
        clean.append({"role": role, "content": content[:700]})
    return clean


def _analysis_message(message: str, conversation: list[dict]) -> str:
    """Blend recent context into short follow-ups without overriding the ask."""
    normalized = _normalize_text(message)
    if len(normalized) > 28 or not conversation:
        return message
    if _has_any_term(normalized, _GREETING_TERMS + _THANKS_TERMS + _IDENTITY_TERMS + _WELLBEING_TERMS):
        return message
    recent_user = " ".join(
        item["content"]
        for item in conversation[-4:]
        if item["role"] == "user"
    )
    return f"{recent_user}\nFollow-up: {message}".strip()


def _detect_language(message: str, requested: str | None) -> str:
    if _ARABIC_RE.search(message):
        return "ar"
    if re.search(r"[A-Za-z]", message):
        return "en"
    return requested if requested in {"ar", "en"} else "ar"


def _display_port_name(port_code: int, fallback: str | None, lang: str) -> str:
    if lang == "ar":
        return _PORT_NAMES_AR.get(port_code) or str(fallback or port_code)
    return str(fallback or port_code)


def _normalize_text(value: str) -> str:
    text = value.lower()
    replacements = {
        "أ": "ا",
        "إ": "ا",
        "آ": "ا",
        "ة": "ه",
        "ى": "ي",
        "ؤ": "و",
        "ئ": "ي",
        "\u0640": "",
    }
    for old, new in replacements.items():
        text = text.replace(old, new)
    return _NON_WORD_RE.sub(" ", text).strip()


def _display_direction(value: object, lang: str) -> str | None:
    text = str(value or "").strip()
    if not text:
        return None
    if lang != "ar":
        return text
    return _DIRECTION_AR.get(text.lower(), text)


def _display_lane_type(value: object, lang: str) -> str | None:
    text = str(value or "").strip()
    if not text:
        return None
    if lang != "ar":
        return text
    return _LANE_TYPE_AR.get(text.lower(), text)


def _display_procedure(value: object, lang: str) -> str | None:
    text = str(value or "").strip()
    if not text:
        return None
    if lang != "ar":
        return text
    return _PROCEDURE_AR.get(text.lower(), text)


def _display_shift(shift_id: object, label: object, lang: str) -> str | None:
    sid = str(shift_id or "").strip()
    if lang == "ar" and sid:
        return _shift_label(sid, lang)
    text = str(label or sid).strip()
    return text or None


def _display_status(value: str, lang: str) -> str:
    if lang != "ar":
        return value
    return _STATUS_AR.get(value, value)


def _mentioned_other_port(message: str, selected_port_code: int) -> int | None:
    normalized = f" {_normalize_text(message)} "
    for code, aliases in _PORT_ALIASES.items():
        if code == selected_port_code:
            continue
        for alias in aliases:
            alias_norm = _normalize_text(alias)
            if len(alias_norm) >= 4 and f" {alias_norm} " in normalized:
                return code
    return None


def _asks_all_ports(message: str) -> bool:
    normalized = _normalize_text(message)
    return any(term in normalized for term in (_normalize_text(t) for t in _ALL_PORTS_TERMS))


def _contains_term(normalized: str, term: str) -> bool:
    term_norm = _normalize_text(term)
    if not term_norm:
        return False
    if len(term_norm) <= 2 or " " not in term_norm:
        return f" {term_norm} " in f" {normalized} "
    return term_norm in normalized


def _has_any_term(normalized: str, terms: Iterable[str]) -> bool:
    return any(_contains_term(normalized, term) for term in terms)


def _group_terms(groups: dict[str, tuple[str, ...]]) -> tuple[str, ...]:
    return tuple(term for terms in groups.values() for term in terms)


def _is_out_of_scope(message: str) -> bool:
    normalized = _normalize_text(message)
    if _has_any_term(normalized, _OUT_OF_SCOPE_TERMS):
        return True
    if _has_any_term(normalized, _ALLOWED_TERMS):
        return False
    if _has_any_term(normalized, _VAGUE_RESOURCE_TERMS):
        return False
    if _has_any_term(normalized, _GREETING_TERMS) or _has_any_term(normalized, _HELP_TERMS):
        return False
    if _has_any_term(normalized, _THANKS_TERMS) or _has_any_term(normalized, _IDENTITY_TERMS):
        return False
    if _has_any_term(normalized, _WELLBEING_TERMS) or _has_any_term(normalized, _CASUAL_ACK_TERMS):
        return False
    if _has_any_term(normalized, _group_terms(_SHIFT_TERMS)):
        return False
    if _has_any_term(normalized, _group_terms(_DIRECTION_TERMS)):
        return False
    if _has_any_term(normalized, _group_terms(_LANE_TYPE_TERMS)):
        return False
    if _has_any_term(normalized, _group_terms(_PROCEDURE_TERMS)):
        return False
    return True


def _classify_intent_legacy(message: str) -> str:
    text = _normalize_text(message)
    has = lambda *terms: any(_normalize_text(term) in text for term in terms)
    if has("وش يعني", "what does", "define", "definition", "تعريف"):
        return "definitions"
    if has("مسائي", "المسائية", "evening", "shift 2"):
        return "shift_stability_2"
    if has("صباح", "الأولى", "الاولي", "morning", "shift 1"):
        return "shift_stability_1"
    if has("ليل", "الثالثة", "الثالثه", "night", "shift 3"):
        return "shift_stability_3"
    if has("أي شفت", "اي شفت", "which shift", "موظفين أكثر", "most staff", "employees more"):
        return "employee_shift"
    if has("كم مسار", "مسار إضافي", "مسارات اضافية", "extra lane", "additional lane"):
        return "lane_gap"
    if has("موظف إضافي", "موظفين إضافيين", "extra employee", "additional staff"):
        return "employee_gap"
    if has("ليه", "لماذا", "why", "critical", "حرج", "حرجة"):
        return "critical_reason"
    if has("فرق", "difference", "الحالية والمقترحة", "current and recommended"):
        return "difference"
    if has("gap", "gaps", "shortage", "فجوة", "نقص", "احتياج"):
        return "gaps"
    return "summary"


def _answer_by_intent_legacy(ctx: AssistantContext, intent: str) -> dict:
    if intent == "definitions":
        return _answer_definitions(ctx)
    if intent.startswith("shift_stability_"):
        return _answer_shift_stability(ctx, intent.rsplit("_", 1)[-1])
    if intent == "employee_shift":
        return _answer_employee_shift(ctx)
    if intent == "lane_gap":
        return _answer_lane_gap(ctx)
    if intent == "employee_gap":
        return _answer_employee_gap(ctx)
    if intent == "critical_reason":
        return _answer_critical_reason(ctx)
    if intent == "difference":
        return _answer_difference(ctx)
    if intent == "gaps":
        return _answer_gaps(ctx)
    return _answer_summary(ctx)


def _detect_group(normalized: str, groups: dict[str, tuple[str, ...]]) -> str | None:
    for key, terms in groups.items():
        if _has_any_term(normalized, terms):
            return key
    return None


def _detect_shift_id(normalized: str) -> str | None:
    return _detect_group(normalized, _SHIFT_TERMS)


def _classify_intent(message: str) -> str:
    text = _normalize_text(message)
    has = lambda *terms: _has_any_term(text, terms)
    resource_hint = (
        has(*_ALLOWED_TERMS)
        or has(*_VAGUE_RESOURCE_TERMS)
        or _detect_shift_id(text) is not None
        or _detect_group(text, _DIRECTION_TERMS) is not None
        or _detect_group(text, _LANE_TYPE_TERMS) is not None
        or _detect_group(text, _PROCEDURE_TERMS) is not None
    )
    if has(*_GREETING_TERMS) and not resource_hint:
        return "greeting"
    if has(*_THANKS_TERMS) and not resource_hint:
        return "thanks"
    if has(*_IDENTITY_TERMS) and not resource_hint:
        return "identity"
    if has(*_WELLBEING_TERMS) and not resource_hint:
        return "wellbeing"
    if has(*_CASUAL_ACK_TERMS) and not resource_hint:
        return "ack"
    if has(*_HELP_TERMS):
        return "help"
    if has("what does", "define", "definition", "تعريف", "معنى", "يعني ايش", "وش يعني"):
        return "definitions"
    if has(
        "priority",
        "action",
        "recommend",
        "recommendation",
        "rank",
        "plan",
        "best action",
        "what should",
        "next step",
        "رتب",
        "رتّب",
        "خطة",
        "الخطة",
        "تصرف",
        "الأولوية",
        "الاولوية",
        "الأولويات",
        "وش اسوي",
        "ايش اسوي",
        "وش نسوي",
        "التوصية",
        "ننصح",
        "قرار",
    ):
        return "priority"
    if has(
        "problem",
        "issue",
        "bottleneck",
        "worst",
        "highest gap",
        "top gap",
        "where is the problem",
        "وين المشكلة",
        "المشكلة",
        "اكبر مشكلة",
        "اعلى فجوة",
        "نقطة الضغط",
        "عنق الزجاجة",
    ):
        return "worst_area"
    if has(
        "by shift",
        "shift breakdown",
        "compare shifts",
        "compare",
        "قارن",
        "كل شفت",
        "كل مناوبة",
        "حسب الشفت",
        "حسب المناوبة",
        "قارن الشفتات",
        "المناوبات",
    ):
        return "shift_breakdown"
    if has("which shift", "most staff", "employees more", "اي شفت", "أي شفت", "موظفين اكثر", "موظفين أكثر"):
        return "employee_shift"
    if has("extra lane", "additional lane", "lane gap", "كم مسار", "مسار اضافي", "مسار إضافي", "مسارات اضافية", "مسارات إضافية"):
        return "lane_gap"
    if has("extra employee", "additional staff", "staff gap", "employee gap", "نقص موظفين", "كم موظف", "موظف اضافي", "موظف إضافي"):
        return "employee_gap"
    if has("why", "critical", "حرج", "حرجة", "ليش", "لماذا"):
        return "critical_reason"
    if has("difference", "current and recommended", "فرق", "الحالي والمقترح", "الحالية والمقترحة"):
        return "difference"
    if has("gap", "gaps", "shortage", "فجوة", "نقص", "احتياج"):
        return "gaps"
    shift_id = _detect_shift_id(text)
    if shift_id:
        return f"shift_stability_{shift_id}"
    return "summary"


def _answer_by_intent(ctx: AssistantContext, intent: str, message: str) -> dict:
    if intent == "greeting":
        return _answer_greeting(ctx)
    if intent == "thanks":
        return _answer_thanks(ctx)
    if intent == "identity":
        return _answer_identity(ctx)
    if intent == "wellbeing":
        return _answer_wellbeing(ctx)
    if intent == "ack":
        return _answer_ack(ctx)
    if intent == "help":
        return _answer_help(ctx)
    if intent == "definitions":
        return _answer_definitions(ctx)

    focus = _focus_context(ctx, message)
    if focus.applied:
        if not focus.rows:
            return _answer_no_focus_data(ctx, focus.label)
        ctx = AssistantContext(
            lang=ctx.lang,
            port_code=ctx.port_code,
            port_name=ctx.port_name,
            date=ctx.date,
            table=ctx.table,
            board=ctx.board,
            evidence=focus.rows,
            focus_label=focus.label,
        )

    if intent.startswith("shift_stability_"):
        return _answer_shift_stability(ctx, intent.rsplit("_", 1)[-1])
    if intent == "employee_shift":
        return _answer_employee_shift(ctx)
    if intent == "priority":
        return _answer_priority(ctx)
    if intent == "worst_area":
        return _answer_worst_area(ctx)
    if intent == "shift_breakdown":
        return _answer_shift_breakdown(ctx)
    if intent == "lane_gap":
        return _answer_lane_gap(ctx)
    if intent == "employee_gap":
        return _answer_employee_gap(ctx)
    if intent == "critical_reason":
        return _answer_critical_reason(ctx)
    if intent == "difference":
        return _answer_difference(ctx)
    if intent == "gaps":
        return _answer_gaps(ctx)
    return _answer_summary(ctx)


def _flatten_evidence(table: dict, port_code: int, port_name: str, lang: str) -> list[dict]:
    rows: list[dict] = []
    date = str(table.get("date") or "")
    for item in table.get("rows", []):
        for shift in item.get("shifts", []):
            row = {
                "portName": port_name,
                "portCode": port_code,
                "date": date,
                "direction": _display_direction(item.get("direction") or item.get("directionAr"), lang),
                "procedure": _display_procedure(item.get("procedure") or item.get("procedureAr"), lang),
                "laneType": _display_lane_type(item.get("laneType"), lang),
                "shift": _display_shift(shift.get("shiftId"), shift.get("shiftName") or shift.get("shiftNameEn"), lang),
                "shiftId": str(shift.get("shiftId") or ""),
                "currentLanes": shift.get("currentLanes"),
                "recommendedLanes": shift.get("recommendedLanes"),
                "extraLanesNeeded": _gap(
                    shift.get("currentLanes"),
                    shift.get("recommendedLanes"),
                    shift.get("extraLanes"),
                ),
                "currentEmployees": shift.get("currentEmployees"),
                "recommendedEmployees": shift.get("recommendedEmployees"),
                "extraEmployeesNeeded": _gap(
                    shift.get("currentEmployees"),
                    shift.get("recommendedEmployees"),
                    shift.get("extraEmployees"),
                ),
                "rawStatus": shift.get("status"),
            }
            status = _classify_status(row)
            row["status"] = _display_status(status, lang)
            row["attentionFlag"] = status
            if _has_any_numeric(row):
                rows.append(row)
    return rows


def _has_any_numeric(row: dict) -> bool:
    keys = (
        "currentLanes",
        "recommendedLanes",
        "extraLanesNeeded",
        "currentEmployees",
        "recommendedEmployees",
        "extraEmployeesNeeded",
    )
    return any(row.get(key) is not None for key in keys)


def _gap(current: object, recommended: object, explicit: object) -> int | None:
    explicit_num = _to_int(explicit)
    if explicit_num is not None:
        return max(0, explicit_num)
    current_num = _to_int(current)
    recommended_num = _to_int(recommended)
    if current_num is None or recommended_num is None:
        return None
    return max(0, recommended_num - current_num)


def _to_int(value: object) -> int | None:
    if value is None:
        return None
    try:
        return int(round(float(value)))
    except (TypeError, ValueError):
        return None


def _classify_status(row: dict) -> str:
    raw = str(row.get("rawStatus") or "").lower()
    lane_gap = int(row.get("extraLanesNeeded") or 0)
    emp_gap = int(row.get("extraEmployeesNeeded") or 0)
    if any(token in raw for token in ("critical", "high", "red", "danger", "حرج")):
        return "critical"
    if any(token in raw for token in ("warn", "attention", "amber", "yellow", "medium", "moderate", "متابعة")):
        return "attention"
    if lane_gap >= 3 or emp_gap >= 10:
        return "critical"
    if lane_gap > 0 or emp_gap > 0:
        return "attention"
    if row.get("recommendedLanes") is None and row.get("recommendedEmployees") is None:
        return "empty"
    return "stable"


def _stats(ctx: AssistantContext) -> dict:
    evidence = ctx.evidence
    counts = {
        "critical": sum(1 for row in evidence if row["attentionFlag"] == "critical"),
        "attention": sum(1 for row in evidence if row["attentionFlag"] == "attention"),
        "stable": sum(1 for row in evidence if row["attentionFlag"] == "stable"),
    }
    if ctx.focus_label:
        return {
            "_lang": ctx.lang,
            "counts": counts,
            "current_lanes": _sum_int(evidence, "currentLanes"),
            "recommended_lanes": _sum_int(evidence, "recommendedLanes"),
            "extra_lanes": _sum_int(evidence, "extraLanesNeeded"),
            "current_employees": _sum_int(evidence, "currentEmployees"),
            "recommended_employees": _sum_int(evidence, "recommendedEmployees"),
            "extra_employees": _sum_int(evidence, "extraEmployeesNeeded"),
            "risk": "high" if counts["critical"] else "medium" if counts["attention"] else "low",
        }
    board = ctx.board
    return {
        "_lang": ctx.lang,
        "counts": counts,
        "current_lanes": _to_int(board.get("currentLanes")),
        "recommended_lanes": _to_int(board.get("neededLanes")),
        "extra_lanes": _to_int(board.get("extraLanes")),
        "current_employees": _to_int(board.get("currentEmployees")),
        "recommended_employees": _to_int(board.get("neededEmployees")),
        "extra_employees": _to_int(board.get("extraEmployees")),
        "risk": str(board.get("riskLevel") or "unknown"),
    }


def _sum_int(rows: Iterable[dict], key: str) -> int | None:
    values = [_to_int(row.get(key)) for row in rows]
    present = [value for value in values if value is not None]
    if not present:
        return None
    return sum(present)


def _answer_summary(ctx: AssistantContext) -> dict:
    st = _stats(ctx)
    counts = st["counts"]
    status = _overall_status(st)
    if ctx.lang == "ar":
        answer = (
            f"حالة الموارد في {ctx.port_name} بتاريخ {ctx.date}: {status}. "
            f"الاحتياج الإضافي: {_fmt(st['extra_lanes'])} مسارات و"
            f" {_fmt(st['extra_employees'])} موظفين. "
            f"الصفوف: {counts['critical']} حرجة، {counts['attention']} متابعة، {counts['stable']} مستقرة."
        )
    else:
        answer = (
            f"Resource status for {ctx.port_name} on {ctx.date}: {status}. "
            f"Additional need: {_fmt(st['extra_lanes'])} lanes and {_fmt(st['extra_employees'])} employees. "
            f"Rows: {counts['critical']} critical, {counts['attention']} attention, {counts['stable']} stable."
        )
    return _response_with_evidence(ctx, answer, _top_gap_rows(ctx.evidence), _recommendation(ctx))


def _answer_lane_gap(ctx: AssistantContext) -> dict:
    st = _stats(ctx)
    total = st["extra_lanes"]
    if total is None:
        answer = (
            "لا تتوفر قيمة موثوقة لاحتياج المسارات الإضافية في بيانات QMO."
            if ctx.lang == "ar"
            else "A trusted extra-lane value is not available in QMO data."
        )
    elif ctx.lang == "ar":
        answer = f"نحتاج {_fmt(total)} مسارات إضافية في {ctx.port_name} حسب بيانات QMO للتاريخ {ctx.date}."
    else:
        answer = f"{ctx.port_name} needs {_fmt(total)} additional lanes based on QMO data for {ctx.date}."
    return _response_with_evidence(ctx, answer, _top_rows(ctx.evidence, "extraLanesNeeded"), _recommendation(ctx))


def _answer_employee_gap(ctx: AssistantContext) -> dict:
    st = _stats(ctx)
    total = st["extra_employees"]
    if total is None:
        answer = (
            "لا تتوفر قيمة موثوقة لاحتياج الموظفين الإضافي في بيانات QMO."
            if ctx.lang == "ar"
            else "A trusted extra-employee value is not available in QMO data."
        )
    elif ctx.lang == "ar":
        answer = f"نحتاج {_fmt(total)} موظفين إضافيين في {ctx.port_name} حسب بيانات QMO للتاريخ {ctx.date}."
    else:
        answer = f"{ctx.port_name} needs {_fmt(total)} additional employees based on QMO data for {ctx.date}."
    return _response_with_evidence(ctx, answer, _top_rows(ctx.evidence, "extraEmployeesNeeded"), _recommendation(ctx))


def _answer_employee_shift(ctx: AssistantContext) -> dict:
    shifts = _shift_totals(ctx.evidence)
    top = max(shifts, key=lambda item: item["extraEmployees"], default=None)
    if not top or top["extraEmployees"] <= 0:
        answer = (
            "لا تظهر فجوة موظفين إضافية حسب المناوبات في البيانات الحالية."
            if ctx.lang == "ar"
            else "No additional employee gap is visible by shift in the current data."
        )
        rows = _top_rows(ctx.evidence, "recommendedEmployees")
    elif ctx.lang == "ar":
        answer = (
            f"أكثر مناوبة تحتاج موظفين هي {top['label']} بإجمالي "
            f"{_fmt(top['extraEmployees'])} موظفين إضافيين."
        )
        rows = [row for row in _top_rows(ctx.evidence, "extraEmployeesNeeded") if row.get("shiftId") == top["shiftId"]]
    else:
        answer = (
            f"The shift needing the most staff is {top['label']} with "
            f"{_fmt(top['extraEmployees'])} additional employees."
        )
        rows = [row for row in _top_rows(ctx.evidence, "extraEmployeesNeeded") if row.get("shiftId") == top["shiftId"]]
    return _response_with_evidence(ctx, answer, rows or _top_rows(ctx.evidence, "extraEmployeesNeeded"), _recommendation(ctx))


def _answer_shift_stability(ctx: AssistantContext, shift_id: str) -> dict:
    rows = [row for row in ctx.evidence if row.get("shiftId") == shift_id]
    label = _shift_label(shift_id, ctx.lang)
    critical = sum(1 for row in rows if row["attentionFlag"] == "critical")
    attention = sum(1 for row in rows if row["attentionFlag"] == "attention")
    lane_gap = sum(int(row.get("extraLanesNeeded") or 0) for row in rows)
    emp_gap = sum(int(row.get("extraEmployeesNeeded") or 0) for row in rows)
    stable = critical == 0 and attention == 0 and lane_gap == 0 and emp_gap == 0
    if not rows:
        answer = (
            f"لا توجد بيانات كافية عن {label} لهذا المنفذ."
            if ctx.lang == "ar"
            else f"There is not enough data for {label} at this port."
        )
    elif ctx.lang == "ar":
        answer = (
            f"نعم، {label} مستقرة ولا تظهر فجوات موارد."
            if stable
            else f"لا، {label} تحتاج متابعة: {critical} صفوف حرجة، {attention} متابعة، "
            f"وفجوة إجمالية {_fmt(lane_gap)} مسارات و {_fmt(emp_gap)} موظفين."
        )
    else:
        answer = (
            f"Yes, {label} is stable with no visible resource gaps."
            if stable
            else f"No, {label} needs attention: {critical} critical rows, {attention} attention rows, "
            f"with {_fmt(lane_gap)} lane gaps and {_fmt(emp_gap)} employee gaps."
        )
    return _response_with_evidence(ctx, answer, _top_gap_rows(rows), _recommendation(ctx))


def _answer_critical_reason(ctx: AssistantContext) -> dict:
    rows = [row for row in ctx.evidence if row["attentionFlag"] == "critical"]
    if rows:
        lane_gap = sum(int(row.get("extraLanesNeeded") or 0) for row in rows)
        emp_gap = sum(int(row.get("extraEmployeesNeeded") or 0) for row in rows)
        if ctx.lang == "ar":
            answer = (
                f"المنفذ مصنف كحالة حرجة بسبب صفوف فيها فجوة موارد: "
                f"{_fmt(lane_gap)} مسارات و {_fmt(emp_gap)} موظفين ضمن الصفوف الحرجة."
            )
        else:
            answer = (
                f"The port is Critical because critical rows show resource gaps: "
                f"{_fmt(lane_gap)} lanes and {_fmt(emp_gap)} employees across critical rows."
            )
        return _response_with_evidence(ctx, answer, _top_gap_rows(rows), _recommendation(ctx))

    st = _stats(ctx)
    if ctx.lang == "ar":
        answer = f"لا توجد صفوف حرجة في جدول الموارد الحالي. مستوى المخاطر العام هو {_display_status(st['risk'], ctx.lang)}."
    else:
        answer = f"There are no Critical rows in the current resource table. Overall risk is {st['risk']}."
    return _response_with_evidence(ctx, answer, _top_gap_rows(ctx.evidence), _recommendation(ctx))


def _answer_difference(ctx: AssistantContext) -> dict:
    st = _stats(ctx)
    if ctx.lang == "ar":
        answer = (
            f"الفرق بين الحالي والمقترح: المسارات الحالية {_fmt(st['current_lanes'])} "
            f"والمقترحة {_fmt(st['recommended_lanes'])}، والموظفون الحاليون "
            f"{_fmt(st['current_employees'])} والمقترحون {_fmt(st['recommended_employees'])}."
        )
    else:
        answer = (
            f"Current vs recommended: lanes are {_fmt(st['current_lanes'])} current vs "
            f"{_fmt(st['recommended_lanes'])} recommended, and employees are "
            f"{_fmt(st['current_employees'])} current vs {_fmt(st['recommended_employees'])} recommended."
        )
    return _response_with_evidence(ctx, answer, _top_gap_rows(ctx.evidence), _recommendation(ctx))


def _answer_gaps(ctx: AssistantContext) -> dict:
    st = _stats(ctx)
    if ctx.lang == "ar":
        answer = (
            f"فجوات الموارد لهذا المنفذ: {_fmt(st['extra_lanes'])} مسارات إضافية "
            f"و {_fmt(st['extra_employees'])} موظفين إضافيين."
        )
    else:
        answer = (
            f"Resource gaps for this port: {_fmt(st['extra_lanes'])} additional lanes "
            f"and {_fmt(st['extra_employees'])} additional employees."
        )
    return _response_with_evidence(ctx, answer, _top_gap_rows(ctx.evidence), _recommendation(ctx))


def _answer_definitions(ctx: AssistantContext) -> dict:
    if ctx.lang == "ar":
        answer = (
            "Stable يعني لا توجد فجوة موارد واضحة. Attention يعني توجد فجوة أو إشارة متابعة. "
            "Critical يعني أن الفجوة أو حالة الصف تحتاج تدخل تشغيلي سريع."
        )
    else:
        answer = (
            "Stable means no visible resource gap. Attention means a gap or watch signal exists. "
            "Critical means the row needs fast operational review."
        )
    return _response(
        lang=ctx.lang,
        port_name=ctx.port_name,
        port_code=ctx.port_code,
        date=ctx.date,
        answer=answer,
    )


def _answer_greeting(ctx: AssistantContext) -> dict:
    answer = (
        f"وعليكم السلام. أنا مُعين، أقدر أجاوبك عن موارد {ctx.port_name}: الحالة، النقص، المناوبات، المسارات، الموظفين، والأولوية التشغيلية."
        if ctx.lang == "ar"
        else f"Hello. I am Mu'een. I can answer resource questions for {ctx.port_name}: status, gaps, shifts, lanes, employees, and operational priority."
    )
    return _response(
        lang=ctx.lang,
        port_name=ctx.port_name,
        port_code=ctx.port_code,
        date=ctx.date,
        answer=answer,
    )


def _answer_thanks(ctx: AssistantContext) -> dict:
    answer = (
        f"العفو. أنا معك في موارد {ctx.port_name}، اسألني عن النقص أو الأولوية أو أي مناوبة."
        if ctx.lang == "ar"
        else f"You're welcome. I am here for {ctx.port_name} resource questions: gaps, priorities, or shifts."
    )
    return _response(
        lang=ctx.lang,
        port_name=ctx.port_name,
        port_code=ctx.port_code,
        date=ctx.date,
        answer=answer,
    )


def _answer_identity(ctx: AssistantContext) -> dict:
    answer = (
        f"أنا مُعين، مساعد راصد لموارد QMO في المنفذ المحدد. حاليا أقدر أساعدك في {ctx.port_name} فقط."
        if ctx.lang == "ar"
        else f"I am Mu'een, RASID's QMO resource assistant. Right now I can help with {ctx.port_name} only."
    )
    return _response(
        lang=ctx.lang,
        port_name=ctx.port_name,
        port_code=ctx.port_code,
        date=ctx.date,
        answer=answer,
    )


def _answer_wellbeing(ctx: AssistantContext) -> dict:
    answer = (
        f"بخير دام بيانات {ctx.port_name} واضحة قدامي. قل لي وش تبغى تعرف: الوضع العام، النقص، أو الأولوية؟"
        if ctx.lang == "ar"
        else f"I am doing well. I have {ctx.port_name}'s QMO data ready, so ask me for status, gaps, or priority."
    )
    return _response(
        lang=ctx.lang,
        port_name=ctx.port_name,
        port_code=ctx.port_code,
        date=ctx.date,
        answer=answer,
    )


def _answer_ack(ctx: AssistantContext) -> dict:
    answer = (
        f"تمام. اسألني عن موارد {ctx.port_name} بأي صيغة، وأنا أرجع لك بإجابة مختصرة مع الدليل إذا فيها أرقام."
        if ctx.lang == "ar"
        else f"Great. Ask me about {ctx.port_name}'s resources in any phrasing, and I will answer briefly with evidence when numbers are used."
    )
    return _response(
        lang=ctx.lang,
        port_name=ctx.port_name,
        port_code=ctx.port_code,
        date=ctx.date,
        answer=answer,
    )


def _answer_help(ctx: AssistantContext) -> dict:
    answer = (
        "اسألني بأي صيغة عن موارد هذا المنفذ، مثل: وين المشكلة؟ وش الأولوية؟ كم النقص؟ الشفت المسائي مستقر؟ الجوازات تحتاج موظفين؟"
        if ctx.lang == "ar"
        else "Ask me in any phrasing about this port's resources, for example: where is the issue, what is the priority, what is the gap, is the evening shift stable, or does passport need staff?"
    )
    return _response(
        lang=ctx.lang,
        port_name=ctx.port_name,
        port_code=ctx.port_code,
        date=ctx.date,
        answer=answer,
    )


def _answer_no_focus_data(ctx: AssistantContext, label: str | None) -> dict:
    focus = label or ("هذا التركيز" if ctx.lang == "ar" else "this focus")
    answer = (
        f"ما لقيت صفوف QMO مطابقة لـ {focus} في {ctx.port_name} بتاريخ {ctx.date}."
        if ctx.lang == "ar"
        else f"I did not find QMO rows matching {focus} for {ctx.port_name} on {ctx.date}."
    )
    return _response(
        lang=ctx.lang,
        port_name=ctx.port_name,
        port_code=ctx.port_code,
        date=ctx.date,
        answer=answer,
    )


def _answer_priority(ctx: AssistantContext) -> dict:
    rows = _top_gap_rows(ctx.evidence, limit=1)
    if not rows:
        return _answer_summary(ctx)
    top = rows[0]
    lane_gap = int(top.get("extraLanesNeeded") or 0)
    emp_gap = int(top.get("extraEmployeesNeeded") or 0)
    if ctx.lang == "ar":
        answer = (
            f"الأولوية الآن: {top.get('procedure') or 'الإجراء الأعلى فجوة'} في "
            f"{top.get('shift') or 'المناوبة المعنية'}. الفجوة: {_fmt(lane_gap)} مسارات و {_fmt(emp_gap)} موظفين."
        )
    else:
        answer = (
            f"Priority now: {top.get('procedure') or 'the largest resource gap'} in "
            f"{top.get('shift') or 'the affected shift'}. Gap: {_fmt(lane_gap)} lanes and {_fmt(emp_gap)} employees."
        )
    return _response_with_evidence(ctx, answer, rows, _recommendation(ctx))


def _answer_worst_area(ctx: AssistantContext) -> dict:
    rows = _top_gap_rows(ctx.evidence, limit=1)
    if not rows:
        return _answer_summary(ctx)
    top = rows[0]
    lane_gap = int(top.get("extraLanesNeeded") or 0)
    emp_gap = int(top.get("extraEmployeesNeeded") or 0)
    if ctx.lang == "ar":
        answer = (
            f"أكبر نقطة تحتاج انتباه هي {top.get('procedure') or 'صف الموارد الأعلى فجوة'} "
            f"في {top.get('shift') or 'المناوبة المعنية'}: {_fmt(lane_gap)} مسارات إضافية و {_fmt(emp_gap)} موظفين إضافيين."
        )
    else:
        answer = (
            f"The main issue is {top.get('procedure') or 'the largest resource-gap row'} "
            f"in {top.get('shift') or 'the affected shift'}: {_fmt(lane_gap)} additional lanes and {_fmt(emp_gap)} additional employees."
        )
    return _response_with_evidence(ctx, answer, rows, _recommendation(ctx))


def _answer_shift_breakdown(ctx: AssistantContext) -> dict:
    shifts = sorted(_shift_totals(ctx.evidence), key=lambda item: item["shiftId"])
    if not shifts:
        return _answer_summary(ctx)
    if ctx.lang == "ar":
        parts = [
            f"{item['label']}: {_fmt(item['extraLanes'])} مسارات و {_fmt(item['extraEmployees'])} موظفين"
            for item in shifts
        ]
        answer = "حسب المناوبة: " + "، ".join(parts) + "."
    else:
        parts = [
            f"{item['label']}: {_fmt(item['extraLanes'])} lanes and {_fmt(item['extraEmployees'])} employees"
            for item in shifts
        ]
        answer = "By shift: " + "; ".join(parts) + "."
    return _response_with_evidence(ctx, answer, _top_gap_rows(ctx.evidence), _recommendation(ctx))


def _focus_context(ctx: AssistantContext, message: str) -> QueryFocus:
    normalized = _normalize_text(message)
    rows = ctx.evidence
    labels: list[str] = []
    applied = False

    shift_id = _detect_shift_id(normalized)
    if shift_id:
        applied = True
        labels.append(_shift_label(shift_id, ctx.lang))
        rows = [row for row in rows if str(row.get("shiftId") or "") == shift_id]

    direction = _detect_group(normalized, _DIRECTION_TERMS)
    if direction:
        applied = True
        labels.append(_focus_label("direction", direction, ctx.lang))
        rows = [row for row in rows if _row_matches_terms(row, "direction", _DIRECTION_TERMS[direction])]

    lane_type = _detect_group(normalized, _LANE_TYPE_TERMS)
    if lane_type:
        applied = True
        labels.append(_focus_label("lane_type", lane_type, ctx.lang))
        rows = [row for row in rows if _row_matches_terms(row, "laneType", _LANE_TYPE_TERMS[lane_type])]

    procedure = _detect_group(normalized, _PROCEDURE_TERMS)
    if procedure:
        applied = True
        labels.append(_focus_label("procedure", procedure, ctx.lang))
        rows = [row for row in rows if _row_matches_terms(row, "procedure", _PROCEDURE_TERMS[procedure])]

    status = _detect_status_filter(normalized)
    if status:
        applied = True
        labels.append(_display_status(status, ctx.lang))
        rows = [row for row in rows if row.get("attentionFlag") == status]

    return QueryFocus(rows=rows, label=_join_focus_labels(labels, ctx.lang), applied=applied)


def _row_matches_terms(row: dict, field: str, terms: Iterable[str]) -> bool:
    value = _normalize_text(str(row.get(field) or ""))
    return _has_any_term(value, terms)


def _detect_status_filter(normalized: str) -> str | None:
    if _has_any_term(normalized, ("critical", "حرج", "حرجة", "عالي", "خطير")):
        return "critical"
    if _has_any_term(normalized, ("attention", "warning", "متابعة", "تنبيه", "متوسط")):
        return "attention"
    if _has_any_term(normalized, ("stable rows", "stable row", "صفوف مستقرة", "الصفوف المستقرة")):
        return "stable"
    return None


def _focus_label(kind: str, key: str, lang: str) -> str:
    labels = {
        "ar": {
            "direction": {"arrival": "القدوم", "departure": "المغادرة"},
            "lane_type": {"truck": "الشحن", "passenger": "الركاب"},
            "procedure": {
                "passport": "الجوازات",
                "registration": "تسجيل المركبات",
                "xray": "الأشعة",
                "inspection": "التفتيش",
                "sorting": "الفرز",
                "clearance": "الفسح",
                "insurance": "التأمين",
            },
        },
        "en": {
            "direction": {"arrival": "arrival", "departure": "departure"},
            "lane_type": {"truck": "cargo/trucks", "passenger": "passengers"},
            "procedure": {
                "passport": "passport",
                "registration": "vehicle registration",
                "xray": "x-ray",
                "inspection": "inspection",
                "sorting": "sorting",
                "clearance": "clearance",
                "insurance": "insurance",
            },
        },
    }
    return labels.get(lang, labels["en"]).get(kind, {}).get(key, key)


def _join_focus_labels(labels: list[str], lang: str) -> str | None:
    clean = [label for label in labels if label]
    if not clean:
        return None
    return ("، " if lang == "ar" else ", ").join(dict.fromkeys(clean))


def _shift_totals(evidence: Iterable[dict]) -> list[dict]:
    buckets: dict[str, dict] = {}
    for row in evidence:
        shift_id = str(row.get("shiftId") or "")
        if not shift_id:
            continue
        bucket = buckets.setdefault(
            shift_id,
            {
                "shiftId": shift_id,
                "label": str(row.get("shift") or shift_id),
                "extraEmployees": 0,
                "extraLanes": 0,
            },
        )
        bucket["extraEmployees"] += int(row.get("extraEmployeesNeeded") or 0)
        bucket["extraLanes"] += int(row.get("extraLanesNeeded") or 0)
    return list(buckets.values())


def _shift_label(shift_id: str, lang: str) -> str:
    if lang == "ar":
        return {
            "1": "المناوبة الأولى",
            "2": "المناوبة الثانية",
            "3": "المناوبة الثالثة",
        }.get(shift_id, f"المناوبة {shift_id}")
    return {"1": "Shift 1", "2": "Shift 2", "3": "Shift 3"}.get(shift_id, f"Shift {shift_id}")


def _overall_status(st: dict) -> str:
    counts = st["counts"]
    if counts["critical"] > 0 or st["risk"] == "high":
        return "تحتاج تدخل" if _looks_ar_status(st) else "needs intervention"
    if counts["attention"] > 0 or st["risk"] == "medium":
        return "تحتاج متابعة" if _looks_ar_status(st) else "needs attention"
    return "مستقرة" if _looks_ar_status(st) else "stable"


def _looks_ar_status(st: dict) -> bool:
    return st.get("_lang") == "ar"


def _top_rows(evidence: list[dict], key: str, limit: int = 6) -> list[dict]:
    return sorted(evidence, key=lambda row: int(row.get(key) or 0), reverse=True)[:limit]


def _top_gap_rows(evidence: list[dict], limit: int = 6) -> list[dict]:
    return sorted(
        evidence,
        key=lambda row: (
            {"critical": 3, "attention": 2, "stable": 1, "empty": 0}.get(str(row.get("attentionFlag")), 0),
            int(row.get("extraEmployeesNeeded") or 0),
            int(row.get("extraLanesNeeded") or 0),
        ),
        reverse=True,
    )[:limit]


def _recommendation(ctx: AssistantContext) -> str:
    critical = [row for row in ctx.evidence if row["attentionFlag"] == "critical"]
    attention = [row for row in ctx.evidence if row["attentionFlag"] == "attention"]
    if critical:
        top = _top_gap_rows(critical, limit=1)[0]
        if ctx.lang == "ar":
            return f"ابدأ بمراجعة {top.get('procedure') or 'الإجراء الأعلى فجوة'} في {top.get('shift') or 'المناوبة المعنية'} مع المشرف قبل أي قرار تشغيل."
        return f"Start by reviewing {top.get('procedure') or 'the largest gap'} in {top.get('shift') or 'the affected shift'} with the supervisor before any operational decision."
    if attention:
        if ctx.lang == "ar":
            return "راقب صفوف المتابعة خلال المناوبة الحالية، وراجع التوزيع إذا استمرت الفجوة."
        return "Monitor attention rows during the current shift and review allocation if the gap persists."
    return (
        "استمر بالمراقبة الدورية ولا تغيّر التوزيع بدون اعتماد تشغيلي."
        if ctx.lang == "ar"
        else "Keep routine monitoring and do not change allocation without operational approval."
    )


def _fmt(value: int | None) -> str:
    return "غير متاح" if value is None else str(value)


def _response_with_evidence(
    ctx: AssistantContext,
    answer: str,
    evidence: list[dict],
    recommendation: str | None,
) -> dict:
    return _response(
        lang=ctx.lang,
        port_name=ctx.port_name,
        port_code=ctx.port_code,
        date=ctx.date,
        answer=answer,
        recommendation=recommendation,
        used_numbers=bool(evidence),
        evidence=[_public_evidence(row) for row in evidence],
    )


def _public_evidence(row: dict) -> dict:
    return {
        "portName": row.get("portName"),
        "portCode": row.get("portCode"),
        "date": row.get("date"),
        "direction": row.get("direction"),
        "procedure": row.get("procedure"),
        "laneType": row.get("laneType"),
        "shift": row.get("shift"),
        "currentLanes": row.get("currentLanes"),
        "recommendedLanes": row.get("recommendedLanes"),
        "extraLanesNeeded": row.get("extraLanesNeeded"),
        "currentEmployees": row.get("currentEmployees"),
        "recommendedEmployees": row.get("recommendedEmployees"),
        "extraEmployeesNeeded": row.get("extraEmployeesNeeded"),
        "status": row.get("status"),
        "attentionFlag": row.get("attentionFlag"),
    }


def _response(
    *,
    lang: str,
    port_name: str | None,
    port_code: int | None,
    date: str | None,
    answer: str,
    recommendation: str | None = None,
    used_numbers: bool = False,
    evidence: list[dict] | None = None,
    refused: bool = False,
    unavailable: bool = False,
) -> dict:
    return {
        "assistantName": ASSISTANT_NAME,
        "subtitle": SUBTITLE,
        "language": lang,
        "portName": port_name,
        "portCode": port_code,
        "date": date,
        "answer": answer,
        "recommendation": recommendation,
        "usedNumbers": used_numbers,
        "evidence": evidence or [],
        "refused": refused,
        "unavailable": unavailable,
        "source": SOURCE,
    }


def _unavailable(lang: str, port_name: str, port_code: int, date: str) -> dict:
    answer = (
        "مُعين غير متاح مؤقتا. لوحة راصد ستستمر بالعمل، وحاول مرة أخرى لاحقا."
        if lang == "ar"
        else "Mu'een is temporarily unavailable. The RASID dashboard will continue working; please try again later."
    )
    return _response(
        lang=lang,
        port_name=port_name,
        port_code=port_code,
        date=date,
        answer=answer,
        unavailable=True,
    )


def _refuse_scope(lang: str, port_name: str, port_code: int, date: str) -> dict:
    answer = (
        f"أنا حاليا مرتبط بمنفذ {port_name}. اختر المنفذ الآخر عشان أجاوب عليه."
        if lang == "ar"
        else f"I am currently connected to {port_name}. Select another port before I answer it."
    )
    return _response(
        lang=lang,
        port_name=port_name,
        port_code=port_code,
        date=date,
        answer=answer,
        refused=True,
    )


def _refuse_out_of_scope(lang: str, port_name: str, port_code: int, date: str) -> dict:
    answer = (
        "مُعين متخصص فقط في توزيع موارد راصد للمنفذ المحدد: المسارات، الموظفون، المناوبات، والفجوات."
        if lang == "ar"
        else "Mu'een is specialized only in RASID resource distribution for the selected port: lanes, employees, shifts, and gaps."
    )
    return _response(
        lang=lang,
        port_name=port_name,
        port_code=port_code,
        date=date,
        answer=answer,
        refused=True,
    )


# ─── Intent → deterministic-tool mapping (audit + future routing) ────────────
#
# The deterministic draft (steps 2-4) is built by the legacy ``_answer_by_intent``
# router above. Each intent maps to one of the formal 12 tools in
# :mod:`app.services.qmo_tools` so the audit log records which tool the answer
# would have called even when the legacy router served the response directly.
_INTENT_TOOL_MAP: dict[str, str] = {
    "summary": "get_resource_summary",
    "gaps": "get_resource_gaps",
    "lane_gap": "get_lane_gaps",
    "employee_gap": "get_employee_gaps",
    "employee_shift": "get_shift_breakdown",
    "shift_breakdown": "get_shift_breakdown",
    "shift_stability_1": "get_shift_stability",
    "shift_stability_2": "get_shift_stability",
    "shift_stability_3": "get_shift_stability",
    "critical_reason": "get_critical_reason",
    "worst_area": "get_priority_rows",
    "priority": "get_priority_rows",
    "difference": "get_resource_summary",
    "definitions": None,  # served from internal text, no QMO tool
    "greeting": None,
    "thanks": None,
    "identity": None,
    "wellbeing": None,
    "ack": None,
    "help": None,
}


def _tool_for_intent(intent: str) -> str | None:
    return _INTENT_TOOL_MAP.get(intent, "get_resource_summary")


# ─── LLM prompt assembly + response generation (steps 4-5) ───────────────────


_SYSTEM_PROMPT = (
    "You are Mu'een, RASID's read-only QMO resource assistant for Saudi land-port operations. "
    "You run on an on-prem Qwen model through an OpenAI-compatible endpoint, but the deterministic QMO tools are the source of truth. "
    "Follow Saudi government (SDAIA-aligned) responsible-AI expectations: data minimization, selected-port scope, traceable evidence, "
    "no personal data, no hidden chain-of-thought, and no autonomous operational commands. "
    "Answer only from the deterministic draft and the tool evidence rows. "
    "Do not invent or recompute numbers. Every number in your answer must appear in the tool evidence verbatim. "
    "Do not mention any port other than the selected one. "
    "If the user asks for action, phrase it as a supervisor-review recommendation, not an instruction. "
    "If evidence is thin or missing, say so plainly instead of guessing. "
    "Use a concise, confident, helpful operator style. Arabic answers must be natural Saudi business Arabic."
)


def _evidence_for_prompt(rows: list[dict], limit: int = 6) -> list[dict]:
    clean: list[dict] = []
    for row in rows[:limit]:
        clean.append({
            "direction": row.get("direction"),
            "procedure": row.get("procedure"),
            "laneType": row.get("laneType"),
            "shift": row.get("shift"),
            "currentLanes": row.get("currentLanes"),
            "recommendedLanes": row.get("recommendedLanes"),
            "extraLanesNeeded": row.get("extraLanesNeeded"),
            "currentEmployees": row.get("currentEmployees"),
            "recommendedEmployees": row.get("recommendedEmployees"),
            "extraEmployeesNeeded": row.get("extraEmployeesNeeded"),
            "status": row.get("status"),
            "attentionFlag": row.get("attentionFlag"),
        })
    return clean


def _strip_qwen_thinking(text: str) -> str:
    """Strip any <think>...</think> blocks Qwen may emit, plus surrounding quotes."""
    text = re.sub(r"<think>.*?</think>", "", text, flags=re.IGNORECASE | re.DOTALL)
    return text.strip().strip("\"'")


_NUMBER_TOKEN_RE = re.compile(r"\d+")


def _allowed_numbers(ctx: AssistantContext, result: dict) -> set[str]:
    """Numbers that may appear in the LLM rewrite.

    Includes:
      * every number in the deterministic draft answer or recommendation
      * every number in any evidence row
      * the selected port code and date components (year, month, day)
    """
    allowed: set[str] = set()

    def _scan(value: object) -> None:
        if value is None:
            return
        for match in _NUMBER_TOKEN_RE.finditer(str(value)):
            allowed.add(match.group(0))

    _scan(result.get("answer"))
    _scan(result.get("recommendation"))
    for row in result.get("evidence") or []:
        for key in (
            "currentLanes",
            "recommendedLanes",
            "extraLanesNeeded",
            "currentEmployees",
            "recommendedEmployees",
            "extraEmployeesNeeded",
        ):
            _scan(row.get(key))
        _scan(row.get("portCode"))
        _scan(row.get("date"))
    _scan(ctx.port_code)
    _scan(ctx.date)
    # Common standalone tokens that operators read as labels, not facts.
    for token in ("1", "2", "3", "0"):
        allowed.add(token)
    return allowed


def _mentions_other_port(text: str, selected_port_code: int) -> bool:
    normalized = f" {_normalize_text(text)} "
    for code, aliases in _PORT_ALIASES.items():
        if code == selected_port_code:
            continue
        for alias in aliases:
            alias_norm = _normalize_text(alias)
            if len(alias_norm) >= 4 and f" {alias_norm} " in normalized:
                return True
    return False


def _post_validate_llm_text(
    *,
    ctx: AssistantContext,
    deterministic: dict,
    llm_text: str,
) -> tuple[bool, str | None]:
    """Return ``(ok, reason)`` for an LLM rewrite candidate.

    Hard checks:
      * No number appears in the rewrite that wasn't already in the
        deterministic answer/recommendation/evidence (or that isn't part of
        the selected port code or date).
      * No port other than the selected one is mentioned.
      * The text is non-trivial (longer than just whitespace/punctuation).
    """
    text = (llm_text or "").strip()
    if len(text) < 4:
        return False, "empty_or_too_short"

    if _mentions_other_port(text, ctx.port_code):
        return False, "mentions_other_port"

    allowed = _allowed_numbers(ctx, deterministic)
    for match in _NUMBER_TOKEN_RE.finditer(text):
        token = match.group(0)
        if token in allowed:
            continue
        # Reject any number the model invented, no matter how small. Numbers
        # are operational; the cost of one hallucinated headcount is high.
        return False, f"hallucinated_number:{token}"

    return True, None


def _generate_via_llm(
    *,
    ctx: AssistantContext,
    user_message: str,
    deterministic: dict,
    tool_name: str | None,
    conversation: list[dict] | None,
) -> tuple[str | None, dict]:
    """Generate the LLM rewrite. Returns (validated_text, llm_meta).

    ``validated_text`` is ``None`` whenever the LLM is unavailable, returns
    nothing, or fails post-validation — in all cases the caller keeps the
    deterministic draft.
    """
    rt = qmo_llm_client.runtime()
    meta: dict = {
        "configured": rt.configured,
        "enabled": rt.enabled,
        "provider": rt.provider,
        "model": rt.model,
        "revision": rt.revision or None,
        "fallback_model": rt.fallback_model,
        "model_used": None,
        "fallback_used": False,
        "post_validation": "skipped",
        "latency_ms": None,
        "error": None,
    }
    if not rt.configured:
        meta["error"] = "not_configured"
        return None, meta

    evidence = _evidence_for_prompt(deterministic.get("evidence") or [])
    history_text = "\n".join(
        f"{item['role']}: {item['content']}"
        for item in (conversation or [])[-6:]
    )

    # Approved-context RAG (disabled by default). Never used for numeric
    # answers; only to enrich definitions/explanations when the operator
    # asks a policy-style question.
    context_snippets: list[str] = []
    if qmo_rag.is_enabled():
        snippets = qmo_rag.retrieve_context(
            selected_port_code=ctx.port_code,
            question=user_message,
        )
        context_snippets = [snippet.text for snippet in snippets if snippet.text]

    user_prompt = (
        f"Language: {ctx.lang}\n"
        f"Selected port: {ctx.port_name} ({ctx.port_code})\n"
        f"Date: {ctx.date}\n"
        f"Tool: {tool_name or 'none'}\n"
        f"Recent conversation: {history_text or 'none'}\n"
        f"User question: {user_message}\n"
        f"Deterministic draft answer: {deterministic.get('answer')}\n"
        f"Deterministic recommendation: {deterministic.get('recommendation') or ''}\n"
        f"Evidence rows: {evidence}\n"
    )
    if context_snippets:
        user_prompt += f"Approved context: {context_snippets}\n"
    user_prompt += (
        "\nRewrite the answer for the operator. Preserve every number exactly as in the draft and evidence. "
        "Do not introduce any number that is not in the draft or evidence. "
        "Do not mention any other port. Return only the final answer text, no markdown table."
    )

    llm_result = qmo_llm_client.chat(
        [
            {"role": "system", "content": _SYSTEM_PROMPT},
            {"role": "user", "content": user_prompt},
        ],
        rt=rt,
    )

    meta.update(
        {
            "model_used": llm_result.model_used,
            "fallback_used": llm_result.fallback_used,
            "latency_ms": llm_result.latency_ms,
            "error": llm_result.error,
        }
    )

    if not llm_result.text:
        return None, meta

    candidate = _strip_qwen_thinking(llm_result.text)
    ok, reason = _post_validate_llm_text(
        ctx=ctx,
        deterministic=deterministic,
        llm_text=candidate,
    )
    meta["post_validation"] = "passed" if ok else f"failed:{reason}"
    if not ok:
        return None, meta
    return candidate, meta


def _enhance_with_llm(
    ctx: AssistantContext,
    user_message: str,
    result: dict,
    conversation: list[dict] | None = None,
) -> tuple[dict, dict]:
    """Steps 5 + 6 of the pipeline. Returns (final_result, llm_meta)."""
    if result.get("refused") or result.get("unavailable"):
        return result, {
            "configured": qmo_llm_client.is_configured(),
            "post_validation": "skipped",
            "error": "skipped_refused_or_unavailable",
        }

    intent = result.get("_intent")
    tool_name = _tool_for_intent(str(intent or ""))

    validated_text, meta = _generate_via_llm(
        ctx=ctx,
        user_message=user_message,
        deterministic=result,
        tool_name=tool_name,
        conversation=conversation,
    )
    if not validated_text:
        return result, meta

    enhanced = dict(result)
    enhanced["answer"] = validated_text
    rt = qmo_llm_client.runtime()
    enhanced["source"] = f"{SOURCE}+{meta.get('model_used') or rt.model}"
    return enhanced, meta


def _audit(
    *,
    port_code: int,
    date: str,
    intent: str,
    result: dict,
    llm_meta: dict | None = None,
    tool_name: str | None = None,
) -> None:
    """Structured audit log for one assistant turn.

    Redacted by design: no raw user text, no personal data, no evidence-row
    payloads. Records which tool was selected, how the LLM behaved, and
    whether post-validation accepted or rejected the rewrite.
    """
    meta = llm_meta or {}
    _LOG.info(
        "qmo_assistant_answer port_code=%s date=%s intent=%s tool=%s refused=%s unavailable=%s "
        "evidence_count=%s llm_configured=%s llm_provider=%s llm_model=%s llm_revision=%s "
        "llm_model_used=%s llm_fallback_used=%s post_validation=%s llm_latency_ms=%s",
        port_code,
        date,
        intent,
        tool_name or "",
        bool(result.get("refused")),
        bool(result.get("unavailable")),
        len(result.get("evidence") or []),
        bool(meta.get("configured")),
        meta.get("provider"),
        meta.get("model"),
        meta.get("revision") or "",
        meta.get("model_used") or "",
        bool(meta.get("fallback_used")),
        meta.get("post_validation") or "skipped",
        meta.get("latency_ms"),
    )
