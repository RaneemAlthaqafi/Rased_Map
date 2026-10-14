"""Monthly anonymous staffing plans with fixed or rotating shifts.

Fixed mode keeps employees together in a small number of rest teams instead
of staggering every individual by one day. Rotating mode uses three staggered
teams and changes shifts only after each complete rest block.
Both modes retain the uploaded pool size, preserve calendar continuity from
an explicit reference date, and report uncovered minimums.
"""
from __future__ import annotations

import calendar
import math
import re
from dataclasses import dataclass, field
from datetime import date

from ..peak_hours import compute_hour_peaks
from .models import QMORosterRule

# Fixed reference date the work/rest cycle is anchored to, so a roster
# generated for any month continues each employee's rotation seamlessly
# from wherever the previous month left off, rather than resetting every
# employee to day 1 of their cycle on the 1st of each month.
CYCLE_EPOCH = date(2026, 1, 1)

SHIFT_CODE = {1: "D", 2: "S", 3: "N"}
REST_CODE = "REST"
OVERTIME_PREFIX = "OVERTIME:"
OVERLAP_PREFIX = "OVERLAP:"
SHIFT_LENGTH_HOURS = 8
MAX_CONSECUTIVE_OVERLAP_DAYS = 1
MAX_OVERLAP_WORKDAY_SHARE = 0.25
MIN_REST_BETWEEN_SHIFTS_HOURS = 12
MAX_START_TIME_CHANGE_HOURS = 6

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
    rest_day: int | None = None
    status_code: str | None = None


@dataclass
class GenerationResult:
    rows: list[AssignmentRow] = field(default_factory=list)
    warnings: list[CoverageWarning] = field(default_factory=list)


@dataclass
class SurplusSuggestion:
    """Advisory-only suggestion for `QMORosterRule.surplus_count`, derived
    from real peak-hour traffic volume and the business-supplied
    `productivity_per_hour` config (vehicles/hour one employee of this
    job_family handles for this lane_type -- see QMORosterRule docstring).
    Never applied automatically -- `surplus_count` stays a manual field;
    this is a number + explanation for a human to accept, adjust, or ignore.
    """
    suggested_surplus: int
    current_surplus: int
    peak_shift: int
    productivity_per_employee: float | None
    peak_hour_volume: float | None
    baseline_hourly_volume: float | None
    reasoning: str
    needs_human_review: bool
    review_reasons: list[str] = field(default_factory=list)


def _hours_in_window(start: int, end: int) -> list[int]:
    if start < end:
        return list(range(start, end))
    return list(range(start, 24)) + list(range(0, end))


def _unreviewed(
    *, current_surplus: int, peak_shift: int, reasoning: str, review_reason: str,
    productivity_per_employee: float | None = None, baseline_hourly_volume: float | None = None,
) -> SurplusSuggestion:
    return SurplusSuggestion(
        suggested_surplus=current_surplus,
        current_surplus=current_surplus,
        peak_shift=peak_shift,
        productivity_per_employee=productivity_per_employee,
        peak_hour_volume=None,
        baseline_hourly_volume=baseline_hourly_volume,
        reasoning=reasoning,
        needs_human_review=True,
        review_reasons=[review_reason],
    )


def suggest_surplus(
    *,
    hourly_totals: dict[int, float],
    shift_windows: list[tuple[int, int, str]],
    peak_shift: int,
    shift_1_min: int,
    shift_2_min: int,
    shift_3_min: int,
    current_surplus: int,
    productivity_per_employee: float | None,
    threshold: float = 1.3,
    min_consecutive_hours: int = 2,
) -> SurplusSuggestion:
    """Suggest how many extra employees the peak shift may need, from real
    traffic volume and the business-configured `productivity_per_employee`
    (vehicles/hour one employee of this job_family/lane_type handles).
    Special/unclear cases are flagged for a human to decide instead of
    guessing -- see `review_reasons`.
    """
    shift_min = {1: shift_1_min, 2: shift_2_min, 3: shift_3_min}.get(peak_shift, 0)

    if productivity_per_employee is None or productivity_per_employee <= 0:
        return _unreviewed(
            current_surplus=current_surplus, peak_shift=peak_shift,
            reasoning="No productivity config set for this job family/lane type -- can't suggest a number yet.",
            review_reason="no_productivity_config",
        )

    if not hourly_totals:
        return _unreviewed(
            current_surplus=current_surplus, peak_shift=peak_shift,
            reasoning="No traffic data available yet for this port/lane type -- keeping the current value.",
            review_reason="no_volume_data",
            productivity_per_employee=productivity_per_employee,
        )

    # shift_windows is ordered [Shift 1, Shift 2, Shift 3] -- same convention
    # as qmo.SHIFTS / _shift_hours(), so peak_shift (1-3) indexes directly.
    window = shift_windows[peak_shift - 1] if 1 <= peak_shift <= len(shift_windows) else None
    if window is None:
        return _unreviewed(
            current_surplus=current_surplus, peak_shift=peak_shift,
            reasoning="Could not resolve the peak shift's hour window -- keeping the current value.",
            review_reason="no_shift_window",
            productivity_per_employee=productivity_per_employee,
        )

    start, end, _name = window
    window_hours = [h for h in _hours_in_window(start, end) if h in hourly_totals]
    window_values = {h: hourly_totals[h] for h in window_hours}
    if not window_values:
        return _unreviewed(
            current_surplus=current_surplus, peak_shift=peak_shift,
            reasoning="No traffic data falls within the peak shift's hours -- keeping the current value.",
            review_reason="no_volume_in_window",
            productivity_per_employee=productivity_per_employee,
        )

    baseline_hourly_volume = sum(window_values.values()) / len(window_values)

    peaks = [p for p in compute_hour_peaks(hourly_totals, threshold=threshold, min_consecutive_hours=min_consecutive_hours) if p.hour in window_values]
    sustained = [p for p in peaks if p.sustained_peak]
    instantaneous = [p for p in peaks if p.is_peak_hour]
    signal = sustained or instantaneous
    if not signal:
        return _unreviewed(
            current_surplus=current_surplus, peak_shift=peak_shift,
            reasoning="No clear peak pattern in the data for this shift -- keeping the current value.",
            review_reason="no_peak_pattern",
            productivity_per_employee=productivity_per_employee,
            baseline_hourly_volume=round(baseline_hourly_volume, 2),
        )

    peak_hour_volume = max(p.value for p in signal)
    needed_at_peak = int(-(-peak_hour_volume // productivity_per_employee))  # ceil
    suggested_surplus = max(0, needed_at_peak - shift_min)

    review: list[str] = []
    if suggested_surplus > current_surplus + shift_min:
        review.append("large_increase")

    reasoning = (
        f"Peak-shift traffic reaches ~{peak_hour_volume:.0f}/hr; at "
        f"~{productivity_per_employee:.1f}/hr per employee, that implies {needed_at_peak} staff "
        f"needed at peak vs. {shift_min} configured -> suggested surplus {suggested_surplus}."
    )
    if "large_increase" in review:
        reasoning += " This is a large jump from the current value -- please verify before applying."

    return SurplusSuggestion(
        suggested_surplus=suggested_surplus,
        current_surplus=current_surplus,
        peak_shift=peak_shift,
        productivity_per_employee=round(productivity_per_employee, 2),
        peak_hour_volume=round(peak_hour_volume, 2),
        baseline_hourly_volume=round(baseline_hourly_volume, 2),
        reasoning=reasoning,
        needs_human_review=bool(review),
        review_reasons=review,
    )


def employee_code(job_family: str, lane_type: str, index: int) -> str:
    return f"{job_family.strip()}-{lane_type.strip()} Emp{index}"


def build_pool(rule: QMORosterRule, work_days: int = DEFAULT_WORK_DAYS, rest_days: int = DEFAULT_REST_DAYS) -> list[tuple[str, int]]:
    """Returns [(employee_code, assigned_shift), ...] in deterministic order.

    Numbering order: shift_1 pool, then shift_2, then shift_3, then the
    surplus pool (assigned to rule.peak_shift). Re-running generation with
    unchanged rule inputs reproduces identical employee codes.
    """
    pool: list[tuple[str, int]] = []
    counts = [rule.shift_1_min or 0, rule.shift_2_min or 0, rule.shift_3_min or 0]
    total = getattr(rule, "total_employees", None)
    if total is not None:
        # Reserve relief staff for each fixed shift before assigning the
        # remaining pool to peak demand. Never invent staff beyond the upload.
        remaining = total - sum(counts)
        if remaining < 0:
            raise ValueError("Shift minimums cannot exceed Total Employees")
        targets = [math.ceil(n * (work_days + rest_days) / work_days) for n in counts]
        while remaining and any(counts[i] < targets[i] for i in range(3)):
            index = max(range(3), key=lambda i: (targets[i] - counts[i], i == (rule.peak_shift or 1) - 1))
            counts[index] += 1
            remaining -= 1
        counts[(rule.peak_shift or 1) - 1] += remaining
    n = 1
    for shift_no, count in enumerate(counts, 1):
        for _ in range(count):
            pool.append((employee_code(rule.job_family, rule.lane_type, n), shift_no))
            n += 1
    for _ in range((rule.surplus_count or 0) if total is None else 0):
        pool.append((employee_code(rule.job_family, rule.lane_type, n), rule.peak_shift or 1))
        n += 1
    return pool


def stagger_offsets(pool_size: int, cycle_len: int) -> list[int]:
    """Spreads starting offsets evenly across the cycle so rest blocks don't
    all land on the same calendar days."""
    if pool_size <= 0:
        return []
    return [(i * cycle_len) // pool_size for i in range(pool_size)]


def fixed_team_offsets(pool_size: int, work_days: int, rest_days: int) -> list[int]:
    """Assign whole employees to synchronized teams for a fixed shift.

    For the common 12/6 pattern this produces three teams at offsets 0, 6,
    and 12. One complete team rests while the other two work. More general
    patterns use gcd-sized calendar blocks (for example 4/2 also yields three
    teams). Members assigned to the same team always rest and return together.
    """
    if pool_size <= 0:
        return []
    block_days = math.gcd(work_days, rest_days)
    team_count = (work_days + rest_days) // block_days
    # Keep team members contiguous in employee-number/table order. For 15
    # employees on 12/6 this displays as three visible blocks of five rather
    # than interleaving a team as employees 1, 4, 7, ... across the grid.
    return [min(team_count - 1, (index * team_count) // pool_size) * block_days
            for index in range(pool_size)]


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
    rotation_pattern: str = "fixed",
    cycle_start_date: str = "2026-01-01",
    required_by_date: dict[str, tuple[int, int, int]] | None = None,
) -> GenerationResult:
    """Generate D/S/N/REST assignments for one rule row across one month.

    Also detects coverage shortfalls. Employees are assigned to whole teams,
    whose members start rest and return together. Any resulting gap is
    surfaced as a warning rather than hidden by staggering individuals.
    """
    if rotation_pattern not in ("fixed", "rotate_after_rest"):
        raise ValueError("Unknown rotation pattern")
    anchor = date.fromisoformat(cycle_start_date)
    if rotation_pattern == "rotate_after_rest":
        result = generate_rotating_month(rule, month, work_days, rest_days, anchor)
        return rebalance_rest_for_demand(result, rule, work_days, required_by_date) if required_by_date else result
    cycle_len = work_days + rest_days
    pool = build_pool(rule, work_days, rest_days)
    days = days_in_month(month)

    by_shift: dict[int, list[str]] = {1: [], 2: [], 3: []}
    for code, shift_no in pool:
        by_shift[shift_no].append(code)

    shift_min = {1: rule.shift_1_min or 0, 2: rule.shift_2_min or 0, 3: rule.shift_3_min or 0}

    result = GenerationResult()
    for shift_no, members in by_shift.items():
        member_offsets = zip(members, fixed_team_offsets(len(members), work_days, rest_days))
        member_offsets = list(member_offsets)
        for day in days:
            epoch_idx = (day - anchor).days
            working_count = 0
            # Team members share an offset. This removes the one-day
            # per-person staircase while retaining operational coverage.
            for code, offset in member_offsets:
                position = (epoch_idx + offset) % cycle_len
                working = position < work_days
                cell_code = SHIFT_CODE[shift_no] if working else REST_CODE
                result.rows.append(
                    AssignmentRow(
                        employee_code=code,
                        assigned_shift=shift_no,
                        date=day.isoformat(),
                        code=cell_code,
                        rest_day=None if working else position - work_days + 1,
                    )
                )
                if working:
                    working_count += 1
            required = shift_min[shift_no]
            if working_count < required:
                result.warnings.append(CoverageWarning(rule.id, rule.lane_type, rule.job_family, shift_no, day.isoformat(), required, working_count, required - working_count))
    return rebalance_rest_for_demand(result, rule, work_days, required_by_date) if required_by_date else result


def overtime_shift(row: AssignmentRow) -> int | None:
    if row.status_code and row.status_code.startswith(OVERTIME_PREFIX):
        try:
            return int(row.status_code.removeprefix(OVERTIME_PREFIX))
        except ValueError:
            return None
    return None


def overlap_hours(row: AssignmentRow) -> list[int] | None:
    """Return the flexible 8-hour window encoded on an overlap-v2 row."""
    if not row.status_code or not row.status_code.startswith(OVERLAP_PREFIX):
        return None
    try:
        _, raw_start, raw_end = row.status_code.split(":", 2)
        start, end = int(raw_start), int(raw_end)
    except (ValueError, IndexError):
        return None
    if not 0 <= start <= 23 or end != (start + SHIFT_LENGTH_HOURS) % 24:
        return None
    return [(start + offset) % 24 for offset in range(SHIFT_LENGTH_HOURS)]


def _base_hours(row: AssignmentRow, shift_windows: list[tuple[int, int, str]]) -> list[int]:
    start, end, _ = shift_windows[row.assigned_shift - 1]
    return _hours_in_window(start, end)


def rebalance_to_overlap(
    result: GenerationResult,
    rule: QMORosterRule,
    hourly_required_by_date: dict[str, tuple[int, ...]],
    shift_windows: list[tuple[int, int, str]],
) -> GenerationResult:
    """Build a non-destructive flexible-hours overlay for surplus workers.

    The original roster remains authoritative: ``assigned_shift``, ``code``,
    rest placement, employee pool and configured shift counts are never
    changed. Flexible hours are stored only as ``OVERLAP:start:end`` metadata,
    so removing that overlay reproduces the original table exactly.

    Rest cells are never touched and no second shift is added. A worker may
    receive an overlap window only when removing their base-window coverage
    does not uncover any hour. This is the overlap-v2 alternative to
    OT/recall/CR.
    """
    # Fixed-roster warnings compare against configured shift minima. V2 uses
    # the hourly Rased requirement instead, so replace those warnings.
    result.warnings = []
    # Fairness is measured by actual overlap days, not merely how many times a
    # person was selected. Every overlap day forces at least one base-shift
    # day before the employee can be selected again.
    overlap_days: dict[str, int] = {}
    consecutive_overlap: dict[str, int] = {}
    previous_start: dict[str, int] = {}
    previous_overlap_start: dict[str, int] = {}
    last_overlap_day: dict[str, int] = {}
    active_dates = set(hourly_required_by_date)
    scheduled_work_days: dict[str, int] = {}
    for row in result.rows:
        if row.date in active_dates and row.code != REST_CODE:
            scheduled_work_days[row.employee_code] = scheduled_work_days.get(row.employee_code, 0) + 1
    overlap_day_limits = {
        employee: max(1, math.floor(work_days * MAX_OVERLAP_WORKDAY_SHARE))
        for employee, work_days in scheduled_work_days.items()
    }
    for day_index, (day, required_values) in enumerate(sorted(hourly_required_by_date.items())):
        resting = {row.employee_code for row in result.rows
                   if row.date == day and row.code == REST_CODE}
        for employee_code in resting:
            consecutive_overlap[employee_code] = 0
            previous_start.pop(employee_code, None)
            previous_overlap_start.pop(employee_code, None)
        workers = [row for row in result.rows if row.date == day and row.code != REST_CODE]
        windows = {id(row): _base_hours(row, shift_windows) for row in workers}
        selected_today: set[str] = set()

        def coverage() -> list[int]:
            return [sum(hour in windows[id(row)] for row in workers) for hour in range(24)]

        while True:
            current = coverage()
            deficits = [max(0, required_values[h] - current[h]) for h in range(24)]
            if not any(deficits):
                break
            best = None
            for row in workers:
                employee = row.employee_code
                if employee in selected_today:
                    continue
                # After an overlap day, the employee must work at least one
                # normal base-shift day before becoming eligible again.
                if consecutive_overlap.get(employee, 0) >= MAX_CONSECUTIVE_OVERLAP_DAYS:
                    continue
                # An overlap assignment is an exception, not the employee's
                # normal schedule. Cap it at 25% of scheduled working days;
                # unmet demand becomes a visible gap instead of hidden load.
                if overlap_days.get(employee, 0) >= overlap_day_limits.get(employee, 0):
                    continue
                old = windows[id(row)]
                # "Not needed" means this employee can leave without making
                # any currently-covered hour fall below forecast demand.
                if any(current[h] - 1 < required_values[h] for h in old):
                    continue
                starts = ([previous_overlap_start[employee]]
                          if consecutive_overlap.get(employee, 0) > 0 and employee in previous_overlap_start
                          else range(24))
                for start in starts:
                    prior_start = previous_start.get(employee)
                    if prior_start is not None:
                        clock_change = min((start - prior_start) % 24, (prior_start - start) % 24)
                        rest_hours = 16 + start - prior_start
                        if (clock_change > MAX_START_TIME_CHANGE_HOURS
                                or rest_hours < MIN_REST_BETWEEN_SHIFTS_HOURS):
                            continue
                    new = [(start + offset) % 24 for offset in range(SHIFT_LENGTH_HOURS)]
                    gain = sum(deficits[h] > 0 for h in new if h not in old)
                    if gain <= 0:
                        continue
                    days_since_last = day_index - last_overlap_day.get(employee, -10_000)
                    # Any candidate must improve coverage. Among those valid
                    # candidates, fairness is the primary business rule:
                    # least overlap days, then longest since last overlap,
                    # then the window that covers the most deficit hours.
                    score = (
                        -overlap_days.get(employee, 0),
                        days_since_last,
                        gain,
                        -start,
                    )
                    if best is None or score > best[0]:
                        best = (score, row, start, new)
            if best is None:
                break
            _, row, start, new = best
            windows[id(row)] = new
            row.status_code = f"{OVERLAP_PREFIX}{start}:{(start + SHIFT_LENGTH_HOURS) % 24}"
            selected_today.add(row.employee_code)

        for row in workers:
            employee = row.employee_code
            actual_start = windows[id(row)][0]
            previous_start[employee] = actual_start
            if employee in selected_today:
                overlap_days[employee] = overlap_days.get(employee, 0) + 1
                consecutive_overlap[employee] = consecutive_overlap.get(employee, 0) + 1
                previous_overlap_start[employee] = actual_start
                last_overlap_day[employee] = day_index
            else:
                consecutive_overlap[employee] = 0
                previous_overlap_start.pop(employee, None)

        current = coverage()
        for shift, (start, end, _name) in enumerate(shift_windows, 1):
            hours = _hours_in_window(start, end)
            gap = max((max(0, required_values[h] - current[h]) for h in hours), default=0)
            if gap:
                peak_hour = max(hours, key=lambda h: required_values[h] - current[h])
                result.warnings.append(CoverageWarning(
                    rule.id, rule.lane_type, rule.job_family, shift, day,
                    required_values[peak_hour], current[peak_hour], gap,
                ))
    return result


def _covers_shift(row: AssignmentRow, shift: int) -> bool:
    return (row.assigned_shift == shift and row.code != REST_CODE) or overtime_shift(row) == shift


def rebalance_rest_for_demand(
    result: GenerationResult,
    rule: QMORosterRule,
    work_days: int,
    required_by_date: dict[str, tuple[int, int, int]],
) -> GenerationResult:
    """Cover demand with fair overtime first, then compensated rest recall.

    A recall is allowed only when it cannot exceed ``work_days`` consecutive
    work days and a later nominal work day in the same generated month can be
    reserved as compensation. The algorithm never creates employees and never
    changes the uploaded pool size.
    """
    rows_by_employee: dict[str, list[AssignmentRow]] = {}
    active_dates = set(required_by_date)
    for row in result.rows:
        rows_by_employee.setdefault(row.employee_code, []).append(row)
    for rows in rows_by_employee.values():
        rows.sort(key=lambda row: row.date)

    overtime_dates: dict[str, list[date]] = {employee: [] for employee in rows_by_employee}

    # Preserve every employee's base team pattern. Overtime is metadata on an
    # existing work day; it does not move the employee out of their base shift
    # or alter the team's ordinary work/rest cells.
    for day in sorted(required_by_date):
        current_date = date.fromisoformat(day)
        for shift in (1, 2, 3):
            required = required_by_date[day][shift - 1]
            day_rows = [r for r in result.rows if r.date == day and r.assigned_shift == shift]
            available = sum(_covers_shift(r, shift) for r in result.rows if r.date == day)
            shortage = max(0, required - available)
            if not shortage:
                continue

            overtime_candidates = []
            for candidate in result.rows:
                if candidate.date != day or candidate.code == REST_CODE or candidate.assigned_shift == shift or candidate.status_code is not None:
                    continue
                recent = [worked for worked in overtime_dates[candidate.employee_code]
                          if 0 <= (current_date - worked).days < 7]
                if recent:
                    continue
                all_dates = overtime_dates[candidate.employee_code]
                overtime_candidates.append((len(all_dates), all_dates[-1] if all_dates else date.min,
                                            candidate.employee_code, candidate))
            for _count, _last, _code, candidate in sorted(overtime_candidates):
                candidate.status_code = f"{OVERTIME_PREFIX}{shift}"
                overtime_dates[candidate.employee_code].append(current_date)
                shortage -= 1
                if shortage == 0:
                    break

            if shortage == 0:
                continue

            # Reserve the next ordinary work day before applying a recall,
            # guaranteeing that displaced rest is returned as CR.
            for candidate in [r for r in day_rows if r.code == REST_CODE and r.status_code is None]:
                # REST day 1 immediately follows a complete work block; a
                # recall here would exceed the configured consecutive limit,
                # including when the block started in the previous month.
                if candidate.rest_day == 1:
                    continue
                history = rows_by_employee[candidate.employee_code]
                index = history.index(candidate)
                consecutive = 0
                for prior in reversed(history[:index]):
                    if prior.code == REST_CODE:
                        break
                    consecutive += 1
                if consecutive >= work_days:
                    continue
                compensation = next((future for future in history[index + 1:]
                                     if future.date in active_dates and future.code != REST_CODE and future.status_code is None), None)
                if compensation is None:
                    continue
                candidate.code = SHIFT_CODE[shift]
                candidate.rest_day = None
                candidate.status_code = "RECALLED"
                compensation.code = REST_CODE
                compensation.rest_day = None
                compensation.status_code = "COMP_REST"
                shortage -= 1
                if shortage == 0:
                    break

    result.warnings = []
    for day, required_shifts in sorted(required_by_date.items()):
        for shift, required in enumerate(required_shifts, 1):
            available = sum(r.date == day and _covers_shift(r, shift) for r in result.rows)
            if available < required:
                result.warnings.append(CoverageWarning(
                    rule.id, rule.lane_type, rule.job_family, shift, day,
                    required, available, required - available,
                ))
    return result


def generate_rotating_month(rule, month, work_days, rest_days, anchor):
    """Three staggered teams; D -> rest -> S -> rest -> N -> rest.

    Initial shift pools include relief staffing. Rotation happens only after
    the full rest block, never mid-block. Unequal minima may produce gaps:
    preserve rest and rotation and report those gaps rather than invent staff.
    """
    pool = build_pool(rule, work_days, rest_days)
    cycle = work_days + rest_days
    result = GenerationResult()
    minimum = [rule.shift_1_min or 0, rule.shift_2_min or 0, rule.shift_3_min or 0]
    for day in days_in_month(month):
        available = [0, 0, 0]
        # Assign teams across the complete role pool, not separately inside
        # each initial shift. Restarting at every shift produced uneven teams
        # (for example 3/6/6 from a 15-person pool) instead of the source
        # roster's balanced 5/5/5 distribution.
        for index, (code, initial) in enumerate(pool):
            team = index % 3
            elapsed = (day - anchor).days + (team * cycle) // 3
            block, position = divmod(elapsed, cycle)
            shift = (initial - 1 + block) % 3 + 1
            working = position < work_days
            result.rows.append(AssignmentRow(
                f"{code} [{chr(65 + team)}]", shift, day.isoformat(),
                SHIFT_CODE[shift] if working else REST_CODE,
                None if working else position - work_days + 1,
            ))
            available[shift - 1] += int(working)
        for shift in (1, 2, 3):
            if available[shift - 1] < minimum[shift - 1]:
                result.warnings.append(CoverageWarning(rule.id, rule.lane_type, rule.job_family, shift, day.isoformat(), minimum[shift - 1], available[shift - 1], minimum[shift - 1] - available[shift - 1]))
    return result


def roster_row_sort_key(row: dict) -> tuple:
    """Match the operational roster's team-block ordering.

    In rotating rosters team C rests first at the cycle anchor, followed by B
    and A at six-day intervals. Keeping those complete teams together mirrors
    the source business roster instead of interleaving roles or employees.
    Fixed rosters retain the established role/lane ordering.
    """
    code = row["employeeCode"]
    match = re.search(r" Emp(\d+)(?: \[([ABC])\])?$", code)
    number = int(match.group(1)) if match else 0
    team = match.group(2) if match else None
    if team:
        first_work_code = next((value for value in row.get("cells", {}).values() if value != REST_CODE), "D")
        return (0, {"C": 0, "B": 1, "A": 2}[team],
                {"D": 0, "S": 1, "N": 2}.get(first_work_code, 3),
                0 if row["laneType"] == "Cargo" else 1,
                row["jobFamily"], number, code)
    return (1, row["jobFamily"], row["laneType"],
            code[:match.start()] if match else code, number, code)
