"""Mu'een v2 assistant tests.

Covers the spec's guarantees:

* No selected port → rejected
* Asking about another port → rejected with the localized message
* Out-of-scope question → rejected with the localized message
* Numeric answers come from QMO evidence (no hallucinated numbers in draft)
* LLM unavailable → deterministic fallback works and dashboard stays usable
* not_applicable procedures (Passport/Insurance) don't produce numeric answers
* QMO resource table stays shift-level
* ``Number of Lanes`` drives recommended lanes
* ``employees_assigned`` drives recommended employees
* ``ideal_lanes`` / ``ideal_emp_needed`` are NOT used for recommended values
* Post-validation strips an LLM rewrite that invents a number
* Post-validation strips an LLM rewrite that mentions another port
"""
from __future__ import annotations

import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from app.services import qmo_assistant, qmo_llm_client, qmo_store, qmo_tools  # noqa: E402


# ─── Fixtures ────────────────────────────────────────────────────────────────


def _write(path: Path, content: str) -> None:
    path.write_text(content.strip() + "\n", encoding="utf-8")


@pytest.fixture
def qmo_dir(monkeypatch, tmp_path):
    """Stage a small, deterministic out_lanes.csv for a single port/date.

    Includes a gappy row (recommended > current → extra), a stable row, and
    one not-applicable Passport row so the not-applicable behavior is
    exercised.
    """
    monkeypatch.setenv("RASED_QMO_DATA_DIR", str(tmp_path))
    monkeypatch.setenv("RASED_QMO_SEED_DIR", str(tmp_path / "missing-seed"))
    monkeypatch.setenv("RASED_QMO_UPLOAD_DIR", str(tmp_path / "missing-upload"))
    _write(
        tmp_path / "out_lanes.csv",
        """
        PORT_CD,PORT_NAME,DATE,HOUR,LANE_TYPE,DIRECTION,STAGE,CURRENT_LANES,IDEAL_LANES,Number of Lanes,CURRENT_EMPLOYEES,employees_assigned,IDEAL_EMP_NEEDED,UTILIZATION_PCT,WAIT_P90_MIN,PCT_WITH_WAIT
        31,Al Batha,2026-05-13,9,passenger_car,inbound,Inspection,2,99,4,10,14,99,92,35,45
        31,Al Batha,2026-05-13,14,truck,outbound,Customs,1,99,1,8,8,99,40,8,12
        31,Al Batha,2026-05-13,11,passenger_car,inbound,Passport,2,99,3,9,12,99,55,10,18
        """,
    )
    # Guarantee the LLM is "off" unless a test explicitly turns it on.
    monkeypatch.setattr(qmo_llm_client, "is_configured", lambda: False)
    monkeypatch.setattr(
        qmo_llm_client,
        "runtime",
        lambda: qmo_llm_client.LlmRuntime(
            enabled=False,
            provider="vllm",
            base_url="",
            model="Qwen/Qwen3-32B",
            revision="",
            fallback_model="Qwen/Qwen3-14B",
            timeout_seconds=1.0,
            max_tokens=64,
            temperature=0.0,
        ),
    )
    return tmp_path


def _ask(message: str, *, port: int = 31, date: str = "2026-05-13", language: str | None = None):
    return qmo_assistant.answer_question(
        selected_port_code=port,
        date=date,
        message=message,
        language=language,
        history=[],
    )


# ─── Port-scoping and refusal behavior ───────────────────────────────────────


def test_unknown_port_is_handled_gracefully(qmo_dir):
    response = _ask("وش حالة الموارد؟", port=999)
    assert response["unavailable"] is False
    # Refusal text is the localized "no QMO data for this port" message.
    assert "QMO" in response["answer"] or "بيانات" in response["answer"]
    assert response["usedNumbers"] is False
    assert response["evidence"] == []


def test_cross_port_question_is_refused_and_stays_on_selected(qmo_dir):
    response = _ask("كيف حال الخفجي؟", port=31)
    assert response["refused"] is True
    # Selected port should appear in the refusal text, the other port should not.
    assert "البطحاء" in response["answer"]
    assert "الخفجي" not in response["answer"]


def test_out_of_scope_question_is_refused(qmo_dir):
    response = _ask("ما هو طقس البطحاء؟", port=31)
    assert response["refused"] is True
    assert response["usedNumbers"] is False


# ─── Evidence-only numbers + spec column mapping ─────────────────────────────


def test_summary_returns_scoped_evidence_and_numbers_match_tool_output(qmo_dir):
    response = _ask("وش حالة الموارد؟", port=31)
    assert response["refused"] is False
    assert response["unavailable"] is False
    assert response["evidence"], "summary should return scoped evidence rows"
    # The board's selected port should be Al Batha (PORT_CD 31).
    assert response["portCode"] == 31

    # Every number in the deterministic answer must appear somewhere in the
    # evidence rows or be a known port/date/shift token. This is the same
    # invariant the LLM post-validator enforces.
    allowed = set()
    for row in response["evidence"]:
        for key in (
            "currentLanes",
            "recommendedLanes",
            "extraLanesNeeded",
            "currentEmployees",
            "recommendedEmployees",
            "extraEmployeesNeeded",
        ):
            value = row.get(key)
            if value is not None:
                allowed.add(str(int(value)))
    # Add structural tokens that appear in the assistant copy.
    for token in ("1", "2", "3", "0", "31", "2026", "05", "13"):
        allowed.add(token)

    import re

    for match in re.finditer(r"\d+", response["answer"]):
        assert match.group(0) in allowed, (
            f"deterministic answer contains an unsourced number {match.group(0)}; "
            f"answer={response['answer']!r}"
        )


def test_recommended_lanes_come_from_number_of_lanes_not_ideal(qmo_dir):
    """Spec: recommended lanes MUST come from the ``Number of Lanes`` column."""
    table = qmo_store.get_resource_table(port_cd=31, date="2026-05-13")
    # Find the passenger / inbound / Inspection group.
    rows = [r for r in table["rows"] if r["procedure"] == "Inspection"]
    assert rows, "Inspection group should be present in the fixture"
    inspection = rows[0]
    shift1 = next(s for s in inspection["shifts"] if s["shiftId"] == "1")
    # IDEAL_LANES=99 in the CSV; the dashboard MUST pick Number of Lanes (=4).
    assert shift1["recommendedLanes"] == 4
    # IDEAL_EMP_NEEDED=99; employees_assigned=14 must win.
    assert shift1["recommendedEmployees"] == 14


def test_ideal_columns_are_not_used_for_recommended(qmo_dir):
    """Negative assertion: 99 (from IDEAL_*) must NOT surface as recommended."""
    table = qmo_store.get_resource_table(port_cd=31, date="2026-05-13")
    for row in table["rows"]:
        for shift in row["shifts"]:
            assert shift.get("recommendedLanes") != 99
            assert shift.get("recommendedEmployees") != 99


def test_table_remains_shift_level_not_hour_level(qmo_dir):
    """Each row exposes three shift cells, never one cell per hour."""
    table = qmo_store.get_resource_table(port_cd=31, date="2026-05-13")
    for row in table["rows"]:
        shift_ids = sorted(s["shiftId"] for s in row["shifts"])
        assert shift_ids == ["1", "2", "3"]
        # ``hour`` is a leftover from the legacy hourly view and should stay None.
        assert row.get("hour") is None
        for shift in row["shifts"]:
            assert shift.get("hour") is None


# ─── Not-applicable procedures (Passport / Insurance) ────────────────────────


def test_passport_rows_show_dash_and_no_numbers(qmo_dir):
    table = qmo_store.get_resource_table(port_cd=31, date="2026-05-13")
    passport_rows = [r for r in table["rows"] if r["procedure"] == "Passport"]
    assert passport_rows, "Passport row should appear in the table"
    populated_shifts = 0
    for row in passport_rows:
        for shift in row["shifts"]:
            # Suppressed rows never emit lane/employee numbers.
            assert shift.get("currentLanes") is None
            assert shift.get("recommendedLanes") is None
            assert shift.get("currentEmployees") is None
            assert shift.get("recommendedEmployees") is None
            # Shifts that actually have CSV rows are flagged not_applicable.
            if shift.get("status") is not None:
                assert shift["status"] == "not_applicable"
                populated_shifts += 1
    assert populated_shifts >= 1, "fixture should have at least one populated Passport shift"


def test_passport_excluded_from_assistant_evidence(qmo_dir):
    response = _ask("وش حالة الموارد؟", port=31)
    for row in response["evidence"]:
        assert (row.get("procedure") or "").lower() != "passport"


def test_get_procedure_status_refuses_numbers_for_passport(qmo_dir):
    envelope = qmo_tools.get_procedure_status(31, "2026-05-13", "Passport")
    assert envelope["missing_data_reason"] == "procedure_not_applicable"
    assert envelope["answer_data"].get("not_applicable") is True
    assert envelope["evidence_rows"] == []


# ─── 12-tool layer envelope shape ────────────────────────────────────────────


@pytest.mark.parametrize(
    "tool_name",
    [
        "get_resource_summary",
        "get_resource_gaps",
        "get_lane_gaps",
        "get_employee_gaps",
        "get_shift_breakdown",
        "get_critical_reason",
        "get_attention_rows",
        "get_stable_rows",
        "get_priority_rows",
    ],
)
def test_tool_returns_canonical_envelope(qmo_dir, tool_name):
    envelope = qmo_tools.TOOL_REGISTRY[tool_name](31, "2026-05-13")
    assert envelope["source"] == "qmo_resource_tools"
    assert envelope["selected_port_code"] == 31
    assert "answer_data" in envelope
    assert "evidence_rows" in envelope
    assert "missing_data_reason" in envelope
    # Evidence rows carry the selected port only — no cross-port leakage.
    for row in envelope["evidence_rows"]:
        assert row["port_code"] == 31
        assert row["source_file"] == "out_lanes.csv"


def test_shift_stability_tool_filters_by_shift(qmo_dir):
    envelope = qmo_tools.get_shift_stability(31, "2026-05-13", shift_id="2")
    for row in envelope["evidence_rows"]:
        assert row["shift_id"] == "2"


def test_direction_tool_filters_by_direction(qmo_dir):
    envelope = qmo_tools.get_direction_status(31, "2026-05-13", direction="inbound")
    for row in envelope["evidence_rows"]:
        assert "in" in (row.get("direction") or "").lower()


# ─── LLM-down fallback + post-validation ─────────────────────────────────────


def test_assistant_works_with_llm_disabled(qmo_dir):
    """Spec: if local LLM is unavailable, the dashboard must keep working."""
    response = _ask("وش حالة الموارد؟", port=31)
    # The deterministic answer carries the assistant identity and never claims
    # unavailability when QMO data exists.
    assert response["unavailable"] is False
    assert response["answer"]
    assert response["source"] == "qmo_resource_tools"


def test_post_validation_rejects_hallucinated_number(qmo_dir, monkeypatch):
    """An LLM rewrite that introduces a brand-new number must be discarded."""
    monkeypatch.setattr(qmo_llm_client, "is_configured", lambda: True)
    monkeypatch.setattr(
        qmo_llm_client,
        "runtime",
        lambda: qmo_llm_client.LlmRuntime(
            enabled=True,
            provider="vllm",
            base_url="http://fake/v1",
            model="Qwen/Qwen3-32B",
            revision="abcdef",
            fallback_model="Qwen/Qwen3-14B",
            timeout_seconds=1.0,
            max_tokens=64,
            temperature=0.0,
        ),
    )

    def fake_chat(messages, *, rt=None, http_client=None):
        # 9999 cannot exist in the fixture's evidence — must be stripped.
        return qmo_llm_client.LlmResult(
            text="نحتاج 9999 موظف إضافي في البطحاء.",
            model_used="Qwen/Qwen3-32B",
            revision="abcdef",
            fallback_used=False,
            latency_ms=12,
        )

    monkeypatch.setattr(qmo_llm_client, "chat", fake_chat)

    response = _ask("وش حالة الموارد؟", port=31)
    assert "9999" not in response["answer"]
    # The deterministic answer survived: source still flags the tool layer
    # only (no LLM model appended).
    assert response["source"] == "qmo_resource_tools"


def test_post_validation_rejects_cross_port_mention(qmo_dir, monkeypatch):
    """LLM mentioning another port must be discarded."""
    monkeypatch.setattr(qmo_llm_client, "is_configured", lambda: True)
    monkeypatch.setattr(
        qmo_llm_client,
        "runtime",
        lambda: qmo_llm_client.LlmRuntime(
            enabled=True,
            provider="vllm",
            base_url="http://fake/v1",
            model="Qwen/Qwen3-32B",
            revision="abcdef",
            fallback_model="Qwen/Qwen3-14B",
            timeout_seconds=1.0,
            max_tokens=64,
            temperature=0.0,
        ),
    )

    def fake_chat(messages, *, rt=None, http_client=None):
        return qmo_llm_client.LlmResult(
            text="حالة البطحاء جيدة وكذلك الخفجي يحتاج متابعة.",
            model_used="Qwen/Qwen3-32B",
            revision="abcdef",
            fallback_used=False,
            latency_ms=5,
        )

    monkeypatch.setattr(qmo_llm_client, "chat", fake_chat)

    response = _ask("وش حالة الموارد؟", port=31)
    assert "الخفجي" not in response["answer"]
    assert response["source"] == "qmo_resource_tools"


def test_post_validation_accepts_safe_llm_rewrite(qmo_dir, monkeypatch):
    """A rewrite that uses only numbers from the draft/evidence must be kept."""
    monkeypatch.setattr(qmo_llm_client, "is_configured", lambda: True)
    monkeypatch.setattr(
        qmo_llm_client,
        "runtime",
        lambda: qmo_llm_client.LlmRuntime(
            enabled=True,
            provider="vllm",
            base_url="http://fake/v1",
            model="Qwen/Qwen3-32B",
            revision="abcdef",
            fallback_model="Qwen/Qwen3-14B",
            timeout_seconds=1.0,
            max_tokens=64,
            temperature=0.0,
        ),
    )
    safe_text = "حالة موارد البطحاء واضحة من جدول QMO الحالي."

    def fake_chat(messages, *, rt=None, http_client=None):
        return qmo_llm_client.LlmResult(
            text=safe_text,
            model_used="Qwen/Qwen3-32B",
            revision="abcdef",
            fallback_used=False,
            latency_ms=8,
        )

    monkeypatch.setattr(qmo_llm_client, "chat", fake_chat)

    response = _ask("وش حالة الموارد؟", port=31)
    assert response["answer"] == safe_text
    assert response["source"].startswith("qmo_resource_tools+")


def test_assistant_disabled_returns_unavailable(qmo_dir, monkeypatch):
    monkeypatch.setattr(qmo_assistant, "QMO_ASSISTANT_ENABLED", False)
    response = _ask("وش حالة الموارد؟", port=31)
    assert response["unavailable"] is True
    assert response["evidence"] == []


# ─── LLM client primary → fallback model behavior ────────────────────────────


def test_llm_client_falls_back_to_secondary_model(monkeypatch):
    calls: list[str] = []

    rt = qmo_llm_client.LlmRuntime(
        enabled=True,
        provider="vllm",
        base_url="http://fake/v1",
        model="Qwen/Qwen3-32B",
        revision="abcdef",
        fallback_model="Qwen/Qwen3-14B",
        timeout_seconds=0.5,
        max_tokens=32,
        temperature=0.0,
    )

    def fake_try_model(*, model, **kwargs):
        calls.append(model)
        if model == "Qwen/Qwen3-32B":
            return qmo_llm_client.LlmResult(
                text=None,
                model_used=model,
                revision="abcdef",
                fallback_used=False,
                error="boom",
                latency_ms=5,
            )
        return qmo_llm_client.LlmResult(
            text="fallback text",
            model_used=model,
            revision="abcdef",
            fallback_used=True,
            latency_ms=7,
        )

    monkeypatch.setattr(qmo_llm_client, "_try_model", fake_try_model)
    result = qmo_llm_client.chat(
        [{"role": "user", "content": "hi"}],
        rt=rt,
    )
    assert calls == ["Qwen/Qwen3-32B", "Qwen/Qwen3-14B"]
    assert result.text == "fallback text"
    assert result.fallback_used is True
    assert result.model_used == "Qwen/Qwen3-14B"
