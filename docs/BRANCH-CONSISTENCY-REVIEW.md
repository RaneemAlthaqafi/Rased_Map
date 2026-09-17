> See [pre-commit verification](QMO-ROSTER-VERIFICATION.md) and its pending source-priority decision before claiming unchanged equations.

# Shift-table branch consistency review

Compared `feat/shift-table` (including working-tree additions) with refreshed `origin/staging`, commit `b004ec50b33028e38b48009c949e3cbd091c1b1e`.

## Findings corrected

- **Peak formulas differed:** QMO preferred RATIO × 24 while Map/roster excluded zero-volume hours from their average. All now calculate hourly forecast volume / mean of observed hourly volumes, including zeros. Explicit forecast values are authoritative; RATIO is only an input fallback when deriving volume. Missing hours break sustained runs. Threshold and run length come from the same config. Multiple tracks no longer interrupt each other's sustained runs.
- **Surplus suggestions scaled with file duration:** roster traffic used summed volume across dates as vehicles/hour. It now uses mean daily hourly traffic, computes peaks over the full daily profile, reads current Employee productivity, and derives the peak shift afresh.
- **Legacy productivity and totals diverged:** rule writes now synchronize validated productivity into Employee. Rule responses no longer reconstruct total employees as minimums plus legacy surplus. Employee is the staffing authority; legacy mirrors remain for compatibility.
- **Daily net totals hid shift shortages:** surplus and shortage are summed per shift; excess on one shift cannot cancel another shift's gap. Generated snapshots preserve all three minimums, even when a shift has no assigned rows.
- **Capacity upload could remove unrelated ports:** capacity and Admin Employee files now replace only mentioned ports. Other ports and scenario snapshots remain untouched. Capacity replacements cannot orphan retained Employee groups. Roster-page CSV remains a partial update of matching groups at the selected port.
- **Dashboard could invent a peak on a flat day:** removed the fallback that labeled the day's maximum as an upcoming peak when no backend peak flag existed.

## Data ownership

| Data | Authority |
|---|---|
| Shift minimums, total staff, role productivity | Baseline Employee rows, keyed by port/lane/role |
| Stage timings, lanes, stage percentages | Baseline PortConfig |
| Forecast traffic | Canonical forecast store |
| Work/rest cycle, reference date, default pattern | Port roster settings |
| Group rotation override | Roster rule |
| Rest, available staff, surplus, shortage | Generated daily assignments and minimum snapshot |
| What-if staffing/capacity | Explicit scenario snapshots, intentionally separate from baseline |

## Boundaries that must remain clear

- Same peak formula does **not** mean every screen has identical peak hours. Map evaluates one day and direction; QMO may evaluate a particular track; roster selects a typical shift using all loaded dates and both directions of a lane. Compare identical filters when reconciling outputs.
- The forecast chart's daily event-annotation helper uses a separate visual ranking rule. It is not the hourly operational peak detector.
- QMO stage capacity uses processing time and lanes per employee; uploaded role productivity is used by the staffing advisory. These are distinct measures, not interchangeable copies. Roster generation obeys employee counts/minimums; productivity alone does not alter assignments.
- Legacy surplus/leave fields remain on old rule APIs for compatibility. They do not enlarge an explicit Employee pool and are not the roster UI's staffing source. Further schema/API retirement should be a separate migration.
- Three-team rotation is an explicit planning assumption, not a verified official policy. Individual leave, skills and actual employee assignments remain outside this feature.
- Recalculate QMO and regenerate saved rosters after upgrading to these calculation changes. Previously saved outputs are historical snapshots, not automatically recomputed.

See [ROSTER-TEST-FLOW.md](ROSTER-TEST-FLOW.md) for local UI/CSV tests.

## Verification

Full backend suite: 197 passed before the final capacity-orphan check; the final affected upload/API/staffing subset passed all 77 checks, including the additional case. All 15 roster browser flows passed. TypeScript passed. The actual dashboard peak helper passed flat-day/no-false-peak and three-hour sustained-run checks. No merge or commit was performed during that review; see [today’s work log](WORKLOG-2026-09-17.md) for the subsequent push request.
