"""Deterministic QMO tools for Mu'een v2.

Every numeric answer Mu'een ships must come from one of these tools. The LLM
is allowed to rewrite wording and explain — never to compute, infer, or invent
resource numbers.

Each tool returns the canonical envelope::

    {
        "answer_data":         <tool-specific dict>,
        "evidence_rows":       [<EvidenceRow>, ...],
        "missing_data_reason": <str | None>,
        "source":              "qmo_resource_tools",
        "selected_port_code":  <int>,
        "date":                <YYYY-MM-DD>,
    }

The evidence row schema matches the spec (port_name, port_code, date,
direction, procedure, lane_type, shift, current_lanes, recommended_lanes,
extra_lanes_needed, current_employees, recommended_employees,
extra_employees_needed, status, attention_flag, source_file).

These tools are intentionally thin wrappers over ``qmo_store`` — the heavy
parsing, port filtering, and not-applicable suppression already live there.
Keeping the tools thin guarantees the assistant cannot drift away from the
exact logic that drives the dashboard's Resource Status table.
"""
from __future__ import annotations

import logging
from typing import Callable

from . import qmo_store

_LOG = logging.getLogger("rased.qmo_tools")

SOURCE = "qmo_resource_tools"
SOURCE_FILE = qmo_store.QMO_LANES_FILENAME

# Procedures that the spec marks as not-applicable for resource recommendations.
# These rows are dashed/grayed out in the table and MUST NOT contribute
# numeric evidence to Mu'een answers.
_NOT_APPLICABLE_TOKENS = (
    "passport",
    "passports",
    "jawazat",
    "جواز",
    "الجواز",
    "insurance",
    "تأمين",
    "التأمين",
)


def _is_not_applicable(procedure: str | None) -> bool:
    if not procedure:
        return False
    key = procedure.strip().lower()
    return any(token in key for token in _NOT_APPLICABLE_TOKENS)


def _envelope(
    *,
    selected_port_code: int,
    date: str,
    answer_data: dict,
    evidence_rows: list[dict],
    missing_data_reason: str | None = None,
) -> dict:
    return {
        "answer_data": answer_data,
        "evidence_rows": evidence_rows,
        "missing_data_reason": missing_data_reason,
        "source": SOURCE,
        "selected_port_code": selected_port_code,
        "date": date,
    }


# ─── Internal evidence builder ───────────────────────────────────────────────


def _flatten_table_rows(
    table: dict,
    *,
    selected_port_code: int,
) -> list[dict]:
    """Flatten resource-table shift cells into Mu'een evidence rows.

    Honors the spec's column mapping: recommended lanes come from
    ``Number of Lanes`` and recommended employees from
    ``employees_assigned`` / ``employee assigned`` (handled inside
    ``qmo_store.get_resource_table``). Rows for not-applicable procedures are
    excluded so the assistant cannot infer numbers for them.
    """
    rows: list[dict] = []
    table_date = str(table.get("date") or "")
    port_name = str(table.get("portName") or "")
    for item in table.get("rows", []):
        procedure = item.get("procedure")
        if _is_not_applicable(procedure):
            continue
        for shift in item.get("shifts", []):
            current_lanes = shift.get("currentLanes")
            recommended_lanes = shift.get("recommendedLanes")
            extra_lanes = _to_int(shift.get("extraLanes"))
            if extra_lanes is None and current_lanes is not None and recommended_lanes is not None:
                extra_lanes = max(0, int(recommended_lanes) - int(current_lanes))

            current_employees = shift.get("currentEmployees")
            recommended_employees = shift.get("recommendedEmployees")
            extra_employees = _to_int(shift.get("extraEmployees"))
            if extra_employees is None and current_employees is not None and recommended_employees is not None:
                extra_employees = max(0, int(recommended_employees) - int(current_employees))

            row = {
                "port_name": port_name,
                "port_code": selected_port_code,
                "date": table_date,
                "direction": item.get("direction"),
                "procedure": procedure,
                "lane_type": item.get("laneType"),
                "shift": _shift_label(shift),
                "shift_id": str(shift.get("shiftId") or ""),
                "current_lanes": current_lanes,
                "recommended_lanes": recommended_lanes,
                "extra_lanes_needed": extra_lanes,
                "current_employees": current_employees,
                "recommended_employees": recommended_employees,
                "extra_employees_needed": extra_employees,
                "status": shift.get("status"),
                "attention_flag": _attention_flag(shift, extra_lanes, extra_employees),
                "source_file": SOURCE_FILE,
            }
            if _row_has_any_number(row):
                rows.append(row)
    return rows


def _shift_label(shift: dict) -> str:
    name = shift.get("shiftName") or shift.get("shiftNameEn") or shift.get("shiftId")
    return str(name or "").strip()


def _attention_flag(shift: dict, lane_gap: int | None, emp_gap: int | None) -> str:
    raw = str(shift.get("status") or "").lower()
    if any(token in raw for token in ("critical", "high", "red", "danger", "حرج")):
        return "critical"
    if any(token in raw for token in ("warn", "attention", "amber", "yellow", "medium", "moderate", "متابعة")):
        return "attention"
    lane = int(lane_gap or 0)
    emp = int(emp_gap or 0)
    if lane >= 3 or emp >= 10:
        return "critical"
    if lane > 0 or emp > 0:
        return "attention"
    if shift.get("recommendedLanes") is None and shift.get("recommendedEmployees") is None:
        return "empty"
    return "stable"


def _row_has_any_number(row: dict) -> bool:
    keys = (
        "current_lanes",
        "recommended_lanes",
        "extra_lanes_needed",
        "current_employees",
        "recommended_employees",
        "extra_employees_needed",
    )
    return any(row.get(key) is not None for key in keys)


def _to_int(value: object) -> int | None:
    if value is None:
        return None
    try:
        return int(round(float(value)))
    except (TypeError, ValueError):
        return None


def _sum_present(rows: list[dict], key: str) -> int | None:
    values = [_to_int(row.get(key)) for row in rows]
    present = [v for v in values if v is not None]
    if not present:
        return None
    return sum(present)


def _max_present(rows: list[dict], key: str) -> int | None:
    values = [_to_int(row.get(key)) for row in rows]
    present = [v for v in values if v is not None]
    if not present:
        return None
    return max(present)


# ─── Tool 0: shared context loader ───────────────────────────────────────────


def _load_evidence(selected_port_code: int, date: str) -> tuple[list[dict], str, str | None]:
    """Return (evidence_rows, resolved_date, missing_reason)."""
    if not qmo_store.qmo_port_exists(selected_port_code):
        return [], date, "no_qmo_data_for_port"
    table = qmo_store.get_resource_table(port_cd=selected_port_code, date=date)
    if not table.get("hasQmoData"):
        return [], str(table.get("date") or date), "no_qmo_data_for_date"
    rows = _flatten_table_rows(table, selected_port_code=selected_port_code)
    resolved_date = str(table.get("date") or date)
    if not rows:
        return [], resolved_date, "no_resource_rows_with_numbers"
    return rows, resolved_date, None


# ─── Tool 1: get_resource_summary ────────────────────────────────────────────


def get_resource_summary(selected_port_code: int, date: str) -> dict:
    rows, resolved_date, missing = _load_evidence(selected_port_code, date)
    if missing:
        return _envelope(
            selected_port_code=selected_port_code,
            date=resolved_date,
            answer_data={},
            evidence_rows=[],
            missing_data_reason=missing,
        )
    board = qmo_store.get_resource_board(port_cd=selected_port_code, date=date)
    counts = {
        "critical": sum(1 for r in rows if r["attention_flag"] == "critical"),
        "attention": sum(1 for r in rows if r["attention_flag"] == "attention"),
        "stable": sum(1 for r in rows if r["attention_flag"] == "stable"),
    }
    answer = {
        "port_name": board.get("portName") or rows[0].get("port_name"),
        "risk_level": board.get("riskLevel"),
        "readiness_score": board.get("readinessScore"),
        "current_lanes": board.get("currentLanes"),
        "recommended_lanes": board.get("neededLanes"),
        "extra_lanes": board.get("extraLanes"),
        "current_employees": board.get("currentEmployees"),
        "recommended_employees": board.get("neededEmployees"),
        "extra_employees": board.get("extraEmployees"),
        "row_counts": counts,
    }
    return _envelope(
        selected_port_code=selected_port_code,
        date=resolved_date,
        answer_data=answer,
        evidence_rows=_top_gap_rows(rows),
    )


# ─── Tool 2: get_resource_gaps ───────────────────────────────────────────────


def get_resource_gaps(selected_port_code: int, date: str) -> dict:
    rows, resolved_date, missing = _load_evidence(selected_port_code, date)
    if missing:
        return _envelope(
            selected_port_code=selected_port_code,
            date=resolved_date,
            answer_data={},
            evidence_rows=[],
            missing_data_reason=missing,
        )
    answer = {
        "extra_lanes": _sum_present(rows, "extra_lanes_needed"),
        "extra_employees": _sum_present(rows, "extra_employees_needed"),
    }
    gaps = [r for r in rows if (r.get("extra_lanes_needed") or 0) > 0 or (r.get("extra_employees_needed") or 0) > 0]
    return _envelope(
        selected_port_code=selected_port_code,
        date=resolved_date,
        answer_data=answer,
        evidence_rows=_top_gap_rows(gaps or rows),
    )


# ─── Tool 3: get_lane_gaps ───────────────────────────────────────────────────


def get_lane_gaps(selected_port_code: int, date: str) -> dict:
    rows, resolved_date, missing = _load_evidence(selected_port_code, date)
    if missing:
        return _envelope(
            selected_port_code=selected_port_code,
            date=resolved_date,
            answer_data={},
            evidence_rows=[],
            missing_data_reason=missing,
        )
    gaps = [r for r in rows if (r.get("extra_lanes_needed") or 0) > 0]
    answer = {"extra_lanes": _sum_present(rows, "extra_lanes_needed")}
    return _envelope(
        selected_port_code=selected_port_code,
        date=resolved_date,
        answer_data=answer,
        evidence_rows=_top_rows(gaps, "extra_lanes_needed"),
    )


# ─── Tool 4: get_employee_gaps ───────────────────────────────────────────────


def get_employee_gaps(selected_port_code: int, date: str) -> dict:
    rows, resolved_date, missing = _load_evidence(selected_port_code, date)
    if missing:
        return _envelope(
            selected_port_code=selected_port_code,
            date=resolved_date,
            answer_data={},
            evidence_rows=[],
            missing_data_reason=missing,
        )
    gaps = [r for r in rows if (r.get("extra_employees_needed") or 0) > 0]
    answer = {"extra_employees": _sum_present(rows, "extra_employees_needed")}
    return _envelope(
        selected_port_code=selected_port_code,
        date=resolved_date,
        answer_data=answer,
        evidence_rows=_top_rows(gaps, "extra_employees_needed"),
    )


# ─── Tool 5: get_shift_breakdown ─────────────────────────────────────────────


def get_shift_breakdown(selected_port_code: int, date: str) -> dict:
    rows, resolved_date, missing = _load_evidence(selected_port_code, date)
    if missing:
        return _envelope(
            selected_port_code=selected_port_code,
            date=resolved_date,
            answer_data={},
            evidence_rows=[],
            missing_data_reason=missing,
        )
    shifts: dict[str, dict] = {}
    for row in rows:
        sid = row.get("shift_id") or "?"
        bucket = shifts.setdefault(
            sid,
            {
                "shift_id": sid,
                "shift": row.get("shift"),
                "extra_lanes": 0,
                "extra_employees": 0,
                "critical": 0,
                "attention": 0,
                "stable": 0,
            },
        )
        bucket["extra_lanes"] += int(row.get("extra_lanes_needed") or 0)
        bucket["extra_employees"] += int(row.get("extra_employees_needed") or 0)
        flag = row.get("attention_flag")
        if flag in bucket:
            bucket[flag] = int(bucket[flag]) + 1

    answer = {"shifts": sorted(shifts.values(), key=lambda b: str(b["shift_id"]))}
    return _envelope(
        selected_port_code=selected_port_code,
        date=resolved_date,
        answer_data=answer,
        evidence_rows=_top_gap_rows(rows),
    )


# ─── Tool 6: get_shift_stability ─────────────────────────────────────────────


def get_shift_stability(selected_port_code: int, date: str, shift_id: str) -> dict:
    rows, resolved_date, missing = _load_evidence(selected_port_code, date)
    if missing:
        return _envelope(
            selected_port_code=selected_port_code,
            date=resolved_date,
            answer_data={"shift_id": shift_id},
            evidence_rows=[],
            missing_data_reason=missing,
        )
    shift_rows = [r for r in rows if str(r.get("shift_id") or "") == str(shift_id)]
    critical = sum(1 for r in shift_rows if r["attention_flag"] == "critical")
    attention = sum(1 for r in shift_rows if r["attention_flag"] == "attention")
    lane_gap = _sum_present(shift_rows, "extra_lanes_needed") or 0
    emp_gap = _sum_present(shift_rows, "extra_employees_needed") or 0
    stable = bool(shift_rows) and critical == 0 and attention == 0 and lane_gap == 0 and emp_gap == 0
    answer = {
        "shift_id": shift_id,
        "stable": stable,
        "critical_rows": critical,
        "attention_rows": attention,
        "extra_lanes": lane_gap,
        "extra_employees": emp_gap,
    }
    missing_reason = None if shift_rows else "no_rows_for_shift"
    return _envelope(
        selected_port_code=selected_port_code,
        date=resolved_date,
        answer_data=answer,
        evidence_rows=_top_gap_rows(shift_rows),
        missing_data_reason=missing_reason,
    )


# ─── Tool 7: get_critical_reason ─────────────────────────────────────────────


def get_critical_reason(selected_port_code: int, date: str) -> dict:
    rows, resolved_date, missing = _load_evidence(selected_port_code, date)
    if missing:
        return _envelope(
            selected_port_code=selected_port_code,
            date=resolved_date,
            answer_data={},
            evidence_rows=[],
            missing_data_reason=missing,
        )
    critical_rows = [r for r in rows if r["attention_flag"] == "critical"]
    answer = {
        "critical_row_count": len(critical_rows),
        "extra_lanes_in_critical": _sum_present(critical_rows, "extra_lanes_needed") or 0,
        "extra_employees_in_critical": _sum_present(critical_rows, "extra_employees_needed") or 0,
    }
    return _envelope(
        selected_port_code=selected_port_code,
        date=resolved_date,
        answer_data=answer,
        evidence_rows=_top_gap_rows(critical_rows or rows),
        missing_data_reason=None if critical_rows else "no_critical_rows",
    )


# ─── Tool 8: get_attention_rows ──────────────────────────────────────────────


def get_attention_rows(selected_port_code: int, date: str) -> dict:
    return _filter_envelope(selected_port_code, date, lambda r: r["attention_flag"] == "attention")


# ─── Tool 9: get_stable_rows ─────────────────────────────────────────────────


def get_stable_rows(selected_port_code: int, date: str) -> dict:
    return _filter_envelope(selected_port_code, date, lambda r: r["attention_flag"] == "stable")


# ─── Tool 10: get_priority_rows ──────────────────────────────────────────────


def get_priority_rows(selected_port_code: int, date: str) -> dict:
    rows, resolved_date, missing = _load_evidence(selected_port_code, date)
    if missing:
        return _envelope(
            selected_port_code=selected_port_code,
            date=resolved_date,
            answer_data={},
            evidence_rows=[],
            missing_data_reason=missing,
        )
    priority = _top_gap_rows(rows, limit=3)
    answer = {"priority_count": len(priority)}
    return _envelope(
        selected_port_code=selected_port_code,
        date=resolved_date,
        answer_data=answer,
        evidence_rows=priority,
        missing_data_reason=None if priority else "no_priority_rows",
    )


# ─── Tool 11: get_procedure_status ───────────────────────────────────────────


def get_procedure_status(selected_port_code: int, date: str, procedure: str) -> dict:
    proc_key = (procedure or "").strip().lower()
    if not proc_key:
        return _envelope(
            selected_port_code=selected_port_code,
            date=date,
            answer_data={"procedure": procedure},
            evidence_rows=[],
            missing_data_reason="procedure_required",
        )

    rows, resolved_date, missing = _load_evidence(selected_port_code, date)

    # Not-applicable procedures must return a clear answer without numbers,
    # even if the underlying rows exist — the spec requires us to refuse
    # numeric recommendations for passport/insurance.
    if _is_not_applicable(procedure):
        return _envelope(
            selected_port_code=selected_port_code,
            date=resolved_date if rows else date,
            answer_data={"procedure": procedure, "not_applicable": True},
            evidence_rows=[],
            missing_data_reason="procedure_not_applicable",
        )

    if missing:
        return _envelope(
            selected_port_code=selected_port_code,
            date=resolved_date,
            answer_data={"procedure": procedure},
            evidence_rows=[],
            missing_data_reason=missing,
        )

    matched = [r for r in rows if proc_key in str(r.get("procedure") or "").lower()]
    answer = {
        "procedure": procedure,
        "matched_rows": len(matched),
        "extra_lanes": _sum_present(matched, "extra_lanes_needed"),
        "extra_employees": _sum_present(matched, "extra_employees_needed"),
    }
    return _envelope(
        selected_port_code=selected_port_code,
        date=resolved_date,
        answer_data=answer,
        evidence_rows=_top_gap_rows(matched),
        missing_data_reason=None if matched else "no_rows_for_procedure",
    )


# ─── Tool 12: get_direction_status ───────────────────────────────────────────


def get_direction_status(selected_port_code: int, date: str, direction: str) -> dict:
    dir_key = (direction or "").strip().lower()
    if not dir_key:
        return _envelope(
            selected_port_code=selected_port_code,
            date=date,
            answer_data={"direction": direction},
            evidence_rows=[],
            missing_data_reason="direction_required",
        )

    rows, resolved_date, missing = _load_evidence(selected_port_code, date)
    if missing:
        return _envelope(
            selected_port_code=selected_port_code,
            date=resolved_date,
            answer_data={"direction": direction},
            evidence_rows=[],
            missing_data_reason=missing,
        )

    matched = [r for r in rows if dir_key in str(r.get("direction") or "").lower()]
    answer = {
        "direction": direction,
        "matched_rows": len(matched),
        "extra_lanes": _sum_present(matched, "extra_lanes_needed"),
        "extra_employees": _sum_present(matched, "extra_employees_needed"),
    }
    return _envelope(
        selected_port_code=selected_port_code,
        date=resolved_date,
        answer_data=answer,
        evidence_rows=_top_gap_rows(matched),
        missing_data_reason=None if matched else "no_rows_for_direction",
    )


# ─── Shared filter helper ────────────────────────────────────────────────────


def _filter_envelope(
    selected_port_code: int,
    date: str,
    predicate: Callable[[dict], bool],
) -> dict:
    rows, resolved_date, missing = _load_evidence(selected_port_code, date)
    if missing:
        return _envelope(
            selected_port_code=selected_port_code,
            date=resolved_date,
            answer_data={},
            evidence_rows=[],
            missing_data_reason=missing,
        )
    matched = [r for r in rows if predicate(r)]
    return _envelope(
        selected_port_code=selected_port_code,
        date=resolved_date,
        answer_data={"matched_rows": len(matched)},
        evidence_rows=_top_gap_rows(matched),
        missing_data_reason=None if matched else "no_matching_rows",
    )


def _top_gap_rows(evidence: list[dict], limit: int = 6) -> list[dict]:
    return sorted(
        evidence,
        key=lambda row: (
            {"critical": 3, "attention": 2, "stable": 1, "empty": 0}.get(str(row.get("attention_flag")), 0),
            int(row.get("extra_employees_needed") or 0),
            int(row.get("extra_lanes_needed") or 0),
        ),
        reverse=True,
    )[:limit]


def _top_rows(evidence: list[dict], key: str, limit: int = 6) -> list[dict]:
    return sorted(evidence, key=lambda row: int(row.get(key) or 0), reverse=True)[:limit]


# Registry exposed for the pipeline's intent → tool router.
TOOL_REGISTRY: dict[str, Callable[..., dict]] = {
    "get_resource_summary": get_resource_summary,
    "get_resource_gaps": get_resource_gaps,
    "get_lane_gaps": get_lane_gaps,
    "get_employee_gaps": get_employee_gaps,
    "get_shift_breakdown": get_shift_breakdown,
    "get_shift_stability": get_shift_stability,
    "get_critical_reason": get_critical_reason,
    "get_attention_rows": get_attention_rows,
    "get_stable_rows": get_stable_rows,
    "get_priority_rows": get_priority_rows,
    "get_procedure_status": get_procedure_status,
    "get_direction_status": get_direction_status,
}
