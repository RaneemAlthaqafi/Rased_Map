# Local roster test flow

Open http://localhost:3000/roster?port=Al%20Raqee and sign in as an admin.

1. Select **Al Raqee**. Staffing rows come from its baseline Employee table.
2. Click **Download port CSV** to obtain the current values and exact headers. Missing totals must be filled in.
3. For a ready synthetic example, load `data/simulated/roster_35.csv` using **Load CSV for this port**. It has four employee groups, shift minimums 6/4/2, total 20 per group, productivity 30 or 60, and a 12/6 work/rest cycle.
4. Inspect the **Unsaved CSV preview** in the same table. Generation is disabled until you save or discard. Discard restores saved data without changing the baseline.
5. Click **Save CSV changes**. This updates matching baseline Employee rows and the selected port's work/rest pattern. Omitted groups and other ports remain unchanged. Existing computed results for this port are invalidated.
6. Select **September 2026** and click **Generate roster**. Expect 80 employee rows across the four groups, daily rest/available/minimum/surplus/shortage values, and a monthly schedule. Export to Excel.
7. Test UI editing: click **Edit**, change total or productivity, and **Save staffing**. Refresh to confirm persistence, then regenerate. Change work/rest days and **Save work pattern** to test port settings.
8. Test validation with a copy: change the port name, omit a required header, duplicate a group, enter a negative/fractional staff count, zero productivity, or inconsistent work/rest values. Upload must fail without changing saved values.

## CSV mapping

Roster CSV has exactly these ten columns (order may vary):

```csv
Port Name,Lane Type (Trucks / Passenger Vehicles),Employee Roles,Shift 1,Shift 2,Shift 3,Total Employees,Productivity per Hour,Work Days,Rest Days
Al Raqee,Passenger,Inspector,6,4,2,20,30,12,6
```

The first eight columns are shared Employee facts; the last two are port roster settings. All rows must match the selected port and have the same work/rest cycle. Lane keys are `Passenger` or `Cargo`; role keys must match existing Employee groups. Add new groups through Admin first. Total Employees is the full staff pool, including those resting, and must be at least the sum of the shift minimums. Work/rest days are integers from 1 to 365.

Admin's Employee CSV has the first eight columns only. Use the ten-column file on the roster page. Resting, available, surplus, shortage, and peak shift are calculated rather than uploaded. Surplus sums excess staff per shift; shortage sums uncovered minimums per shift. Both can be positive on the same day when employees are assigned to different shifts. Month stays a UI selection.

Saving staffing changes updates the shared QMO baseline. CSV preview alone does not save anything. New roster groups require matching Admin resource configuration. Generate sample files again with `python3 scripts/generate_simulated_data.py --start-date 2026-09-01 --days 30`.


## Team rotation

Arabic QMO label: **تخطيط الطاقة التشغيلية** (operational capacity planning).

Under Work pattern, choose Fixed shift or Rotate teams after rest and set Cycle reference date. Save before generating. For a 12/6 cycle, Team A starts a work block at that date; B and C are offset by 6 and 12 days. Codes show [A], [B], or [C]. Each employee completes 12 days on one shift and 6 rest days before moving day → evening → night. The cycle continues across months; changing the reference date deliberately resets its alignment. Group pattern selectors save immediately and override the port default, allowing fixed and rotating groups at the same port.

This is a configurable planning assumption based on visible work/rest blocks in the supplied sample, not an inferred official rotation policy. Undefined annotations and real identities are not imported. Rotation preserves rest even if coverage becomes insufficient. Unequal requirements (for example 6/4/2) may be better served by fixed shifts; review per-shift warnings after generation. Productivity does not override minimum staffing. CSV keeps its ten-column format and preserves saved rotation patterns and the reference date.

Test rotation with equal minima 2/2/2 and total 9 for a group, work/rest 12/6. Set the group to Rotate after rest, reference date 2026-08-01, and generate August and September. Expect 9 anonymous employee rows, three staggered teams, full 12-day work / 6-day rest runs across the month boundary, and no shift shortage for this balanced case. Then test 6/4/2 with total 20: rotation must report any uncovered shifts without adding employees. Switch that group to Fixed shift to compare coverage.
