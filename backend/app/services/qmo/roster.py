"""Auto-generated monthly employee shift roster.

Given staffing rules (minimum headcount per shift, per port + lane_type +
job_family — QMORosterRule) and a port-level work/rest rotation length
(QMORosterPortSettings), this generates a fixed D/S/N shift assignment for
each generic employee slot, plus a REST marker for days off, for every day
of a requested month.

Employees are permanently ("fixed") assigned to one shift for the whole
rotation — only their work/rest calendar days rotate, staggered across the
pool so rest days don't all cluster on the same calendar days. This mirrors
QMO's existing "shift" business concept (D/S/N headcounts) but produces
dated, per-employee assignments, which nothing else in QMO does today.
"""
from __future__ import annotations

import calendar
from dataclasses import dataclass, field
from datetime import date

from .models import QMORosterRule

# Fixed reference date the work/rest cycle is anchored to, so a roster
# generated for any month continues each employee's rotation seamlessly
# from wherever the previous month left off, rather than resetting every
# employee to day 1 of their cycle on the 1st of each month.
CYCLE_EPOCH = date(2026, 1, 1)

SHIFT_CODE = {1: "D", 2: "S", 3: "N"}
REST_CODE = "REST"

DEFAULT_WORK_DAYS = 12
DEFAULT_REST_DAYS = 6


@dataclass
class CoverageWarning:
    rule_id: int
    lane_type: str
    job_family: str
    shift: int
    date: str
    required: int
    available: int
    gap: int


@dataclass
class AssignmentRow:
    employee_code: str
    assigned_shift: int
    date: str
    code: str


@dataclass
class GenerationResult:
    rows: list[AssignmentRow] = field(default_factory=list)
    warnings: list[CoverageWarning] = field(default_factory=list)


def employee_code(job_family: str, lane_type: str, index: int) -> str:
    return f"{job_family.strip()}-{lane_type.strip()} Emp{index}"


def build_pool(rule: QMORosterRule) -> list[tuple[str, int]]:
    """Returns [(employee_code, assigned_shift), ...] in deterministic order.

    Numbering order: shift_1 pool, then shift_2, then shift_3, then the
    surplus pool (assigned to rule.peak_shift). Re-running generation with
    unchanged rule inputs reproduces identical employee codes.
    """
    pool: list[tuple[str, int]] = []
    n = 1
    for shift_no, count in (
        (1, rule.shift_1_min or 0),
        (2, rule.shift_2_min or 0),
        (3, rule.shift_3_min or 0),
    ):
        for _ in range(count):
            pool.append((employee_code(rule.job_family, rule.lane_type, n), shift_no))
            n += 1
    for _ in range(rule.surplus_count or 0):
        pool.append((employee_code(rule.job_family, rule.lane_type, n), rule.peak_shift or 1))
        n += 1
    return pool


def stagger_offsets(pool_size: int, cycle_len: int) -> list[int]:
    """Spreads starting offsets evenly across the cycle so rest blocks don't
    all land on the same calendar days."""
    if pool_size <= 0:
        return []
    return [(i * cycle_len) // pool_size for i in range(pool_size)]


def is_working_day(offset: int, epoch_day_index: int, work_days: int, cycle_len: int) -> bool:
    position = (epoch_day_index + offset) % cycle_len
    return position < work_days


def _epoch_day_index(day: date) -> int:
    return (day - CYCLE_EPOCH).days


def days_in_month(month: str) -> list[date]:
    year_str, month_str = month.split("-")
    year, mon = int(year_str), int(month_str)
    _, num_days = calendar.monthrange(year, mon)
    return [date(year, mon, d) for d in range(1, num_days + 1)]


def generate_month(
    rule: QMORosterRule,
    month: str,
    *,
    work_days: int = DEFAULT_WORK_DAYS,
    rest_days: int = DEFAULT_REST_DAYS,
) -> GenerationResult:
    """Generate D/S/N/REST assignments for one rule row across one month.

    Also detects coverage shortfalls: because rest days rotate through the
    pool, a shift whose fixed headcount equals its own stated minimum will
    necessarily dip below that minimum on some days. This is surfaced as
    warnings rather than hidden.
    """
    cycle_len = work_days + rest_days
    pool = build_pool(rule)
    days = days_in_month(month)

    by_shift: dict[int, list[str]] = {1: [], 2: [], 3: []}
    for code, shift_no in pool:
        by_shift[shift_no].append(code)

    shift_min = {1: rule.shift_1_min or 0, 2: rule.shift_2_min or 0, 3: rule.shift_3_min or 0}

    result = GenerationResult()
    for shift_no, members in by_shift.items():
        offsets = stagger_offsets(len(members), cycle_len)
        member_offsets = list(zip(members, offsets))
        required = shift_min[shift_no]
        for day in days:
            epoch_idx = _epoch_day_index(day)
            working_count = 0
            for code, offset in member_offsets:
                working = is_working_day(offset, epoch_idx, work_days, cycle_len)
                cell_code = SHIFT_CODE[shift_no] if working else REST_CODE
                result.rows.append(
                    AssignmentRow(
                        employee_code=code,
                        assigned_shift=shift_no,
                        date=day.isoformat(),
                        code=cell_code,
                    )
                )
                if working:
                    working_count += 1
            if working_count < required:
                result.warnings.append(
                    CoverageWarning(
                        rule_id=rule.id,
                        lane_type=rule.lane_type,
                        job_family=rule.job_family,
                        shift=shift_no,
                        date=day.isoformat(),
                        required=required,
                        available=working_count,
                        gap=required - working_count,
                    )
                )
    return result
