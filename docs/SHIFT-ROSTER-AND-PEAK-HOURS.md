> Updated data ownership and peak semantics: see [BRANCH-CONSISTENCY-REVIEW.md](BRANCH-CONSISTENCY-REVIEW.md). The earlier design below is historical where it describes nonzero-hour averages, rule-owned productivity, or derived employee totals.

# Shift Roster & Consistent Peak-Hour Detection

## Purpose

This document records what was built to auto-generate a monthly employee shift
roster inside QMO, and a related change that makes "peak hour" mean the same
thing everywhere in Rased (QMO, the roster, and the dashboard map widget).
It also documents the open items that still need a business-side decision
before they're extended further.

## 1. Shift roster feature

### What it does

Given staffing rules per (port, lane type, job family) — minimum headcount
per shift, plus a surplus for the busiest shift — the roster generator:

- creates a fixed pool of generic employee IDs (e.g. `Customs Inspection-Cargo
  Emp1`), one permanently assigned to each shift (D/S/N) for the whole month
- rotates each employee's rest days on a configurable work/rest cycle
  (default 12 work days / 6 rest days), staggered so rest days don't cluster
- flags (never hides) any day/shift where the rotating rest days drop actual
  coverage below the stated minimum
- exports the result as a formatted, RTL-aware `.xlsx` (roster + warnings
  sheets)

### Why it is *not* scenario/baseline-scoped

QMO's existing `Employee`/`PortConfig` tables are scenario-scoped because
they represent "what-if" staffing plans compared against a baseline. A shift
roster is different: it describes who is actually working at a port, not a
hypothetical variant. So the roster tables carry no `scenario_id` at all —
they're scoped by **port only**:

| Table | Scope | Purpose |
| --- | --- | --- |
| `QMORosterPortSettings` | one row per port | work/rest cycle length (e.g. 12/6) |
| `QMORosterRule` | one row per (port, lane_type, job_family) | shift minimums + surplus |
| `QMORosterAssignment` | one row per (rule, employee, day) | the generated grid |

Access control: writes require admin; reads are scoped to a non-admin
account's own assigned port — the same pattern as everywhere else in QMO,
just without the baseline/scenario indirection.

### Employee identity

Employees are generic, deterministic IDs, not real names — the business
decided this explicitly rather than integrating with an HR system.

### Surplus-count suggestion (advisory)

`QMORosterRule.productivity_per_hour` is a business-supplied number —
vehicles/hour one employee of this job_family is expected to handle for
this lane_type (Cargo/Passenger). Combined with real traffic volume
(the same live-then-snapshot lookup peak-shift detection uses), it powers
an advisory suggestion for `surplus_count`:
`peak-hour volume / productivity_per_hour`, compared against the peak
shift's own configured minimum. See `qmo.roster.suggest_surplus` for the
full logic. The suggestion is never written back automatically — a human
reviews it via the roster rules editor's "Suggest" button and applies it
explicitly. Cases the algorithm can't handle confidently (no productivity
config, no traffic data, no clear peak pattern, or an unusually large
jump) are flagged via `needsHumanReview` rather than guessed.

### API surface

All under `/api/qmo/...`, no `scenario_id` in any path:

- `GET/POST /roster-rules`, `PATCH/DELETE /roster-rules/{id}`
- `GET /roster-rules/{id}/surplus-suggestion` — advisory only, never
  applied automatically
- `GET/PATCH /roster-port-settings`
- `POST /roster/generate`, `GET /roster`
- `GET /roster/export` (`.xlsx` download)

## 2. Consistent peak-hour detection (the "special part")

### The problem

Before this change there were **two different, disagreeing definitions of
"peak hour"** in the codebase:

- QMO's engine (`qmo_real_config.py`): `peak_factor = ratio × 24`, flagged
  "sustained peak" only for 3+ consecutive hours above a fixed threshold
  (1.3). This is the number QMO's own capacity/staffing calculations already
  depend on.
- The dashboard's "upcoming peaks" widget (`UpcomingPeakAlerts.tsx`): a
  separate, day-relative threshold (`max(avg×1.15, max×0.72)`) combined with
  local-maximum detection, computed entirely client-side.

Both were fed by forecast data that ultimately comes from the **same
upload**, but through two different storage paths (see below), and used two
different formulas — so the map could show a different "peak" than QMO would
for the same hour.

### The fix: one shared definition, `backend/app/services/peak_hours.py`

`peak_factor(hour) = hour_value / mean(nonzero hourly values that day)` —
proven mathematically identical to QMO's `ratio × 24` (verified against real
seed data: computed `2.55` vs. QMO's stored `2.56`, rounding-level match).
An hour is a "sustained peak" only if it's part of a run of **3 or more**
consecutive hours above the threshold (matches QMO's existing rule) — a
single busy hour is flagged as `is_peak_hour` but not `sustained_peak`.

This one function is now called from three places:

1. **QMO's own engine** — unchanged (already used an equivalent formula).
2. **`GET /api/forecast/hourly`** — the dashboard's "upcoming peaks" endpoint
   now returns `peak_factor` / `is_peak_hour` / `sustained_peak` per hour,
   computed live. `UpcomingPeakAlerts.tsx` uses these instead of its own
   separate day-relative heuristic.
3. **Roster's peak-shift detection** — picks which shift (D/S/N) a rule's
   surplus employees go to.

### The "no need to upload again for QMO/roster" change

The admin forecast upload writes the canonical `volume_forecasts` table.
Map queries, QMO calculations, roster peak detection, and surplus suggestions
all read those same rows. There is no QMO-specific upload, snapshot table, or
manual synchronization endpoint. Replacing the forecast invalidates derived
QMO results and generated rosters so stale outputs are not presented as current.

### `peak_shift` is not editable

Originally exposed as an editable dropdown, then changed to be fully
server-derived on both create *and* update — a client-supplied value is
silently ignored. This keeps it honest: the field always reflects what the
real traffic data says, recomputed every time the rule is saved (so it stays
current if fresher data is uploaded later), rather than a value someone
could accidentally leave stale or contradicting the actual traffic pattern.

## 3. Open items — do not guess, confirm with the business first

1. ~~R / L / M status-code meanings~~ — **resolved**: the business decided
   to work with `D`/`S`/`N`/`REST`/`V` only. `R`/`L`/`M` are dropped; no
   further work needed on them.
2. ~~`surplus_count` stays manual~~ — **partially resolved**: a new
   business-supplied field, `QMORosterRule.productivity_per_hour`
   (vehicles/hour one employee of this job_family is expected to handle for
   this lane_type — Cargo/Passenger), combined with real traffic volume,
   now drives an **advisory suggestion** for `surplus_count` via
   `GET /api/qmo/roster-rules/{id}/surplus-suggestion`
   (`qmo.roster.suggest_surplus`). It is never written back automatically —
   `surplus_count` stays a manual field; the suggestion is a number +
   plain-language reasoning for a human to accept, adjust, or ignore.
   Cases the algorithm can't handle confidently (no productivity config set,
   no traffic data yet, no clear peak pattern, or an unusually large jump
   from the current value) are explicitly flagged via `needsHumanReview` /
   `reviewReasons` rather than guessed.
3. **`on_leave_min/max` / `without_leave_count`** — stored as given but not
   consumed by generation; would need R/L/M semantics, and since those are
   now dropped (item 1), this is likely moot unless `V` needs similar
   min/max tracking — confirm with the business if that's still wanted.
4. **Cycle continuity** — the 12/6 (or custom) work/rest rotation is
   anchored to a fixed epoch date, so it continues seamlessly across month
   boundaries rather than resetting on the 1st of each month. Confirmed
   business decision, not an assumption.
5. **Employee/shift config duplication** — `Employee` (scenario-scoped,
   keyed by `employee_role`) and `QMORosterRule` (port-scoped, keyed by
   `lane_type`+`job_family`) are two separate places that both describe
   "how many employees per shift," with no shared key between them and
   nothing keeping them in sync. Raised during this work; the business
   wants to think through the right way to unify them before committing to
   an approach — parked, not decided against.

## Verification

- Backend: 135 tests passing (Python 3.12, matching the production image —
  the local dev venv is Python 3.14 and can't build some pinned deps, so
  tests were run in Docker), including dedicated coverage for the shared
  peak-hour module, the roster generation algorithm, and the live-vs-snapshot
  peak-shift fallback behavior.
- Frontend: `tsc --noEmit` and `next build` both clean.
- Manually verified end-to-end against real seed data (Al Khafji, الرقعي)
  through the actual HTTP API: rule creation with live peak-shift detection,
  multi-rule combined generation, grid fetch, and `.xlsx` export — all cross-
  checked against the real staffing numbers originally supplied for الرقعي.
