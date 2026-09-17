# Pre-commit QMO and roster verification

Verification was performed before committing. Application inputs were not changed: the example uses a SQLite read-only backup in a temporary directory.

## Complete example

Al Raqee, September 2026: 2,880 uploaded forecast rows; four lane/role groups; minimums 6/4/2; sample total of 20 employees per group; productivity 30/60; 12 workdays / 6 rest days. Total staff is explicitly simulated because uploaded baseline totals are missing. This is a complete run through the actual calculation services, not certified real-world staffing.

Compared original staging and pre-review HEAD QMO engines with the current engine on identical inputs. Staging requires DD-Mon-YY dates; only that representation was adapted for comparison.

| Result | Outcome |
|---|---|
| QMO lane-result rows | 5,760 |
| Daily metrics / shift summaries | 120 / 90 |
| Dates processed | 30 |
| Compared peak factors, lane requirements, staff assignments, waiting vehicles, sustained peaks, extra-staff suggestions | Zero differences from staging and HEAD on this example |
| Matched Map/QMO stream comparisons | 2,880 rows, zero factor difference |
| Roster peak shift | Shift 2 for all four groups |
| Fixed roster | 80 slots × 30 days = 2,400 assignments; zero coverage warnings |
| Rotating roster | 80 slots, 2,400 assignments; 92 coverage warnings; total gap 140 staff-shift-days |
| Repeat generation | Identical grids |
| Arabic Excel | Both modes generated and workbooks opened |
| CSV preview, save, invalid-port rejection | Passed; preview and rejection preserve inputs |
| Editing and scenario isolation | Baseline results invalidated; scenario staffing preserved |

Rotation can under-cover uneven 6/4/2 requirements. Fixed shifts are the suitable tested choice for this example. Successful generation does not guarantee sufficient coverage.

## Rule checks and remaining decision

Corrected a rounding regression: original QMO rounds 1.296 to 1.30 before comparing against 1.3. The shared helper now preserves that boundary behavior. Shared configuration respects QMO_CONFIG_PATH.

One business-rule difference remains pending a user decision: conflicting RATIO versus explicit hourly forecasts. Original QMO trusts RATIO × 24; reviewed code trusts forecast shape. A counterexample gives factor 1.00 versus 2.91 and different peak flags. The matching complete example does not prove all historical equations are unchanged for every upload. Do not commit this as strict historical-equation preservation until source priority is settled.

## Reproduce

Run `backend/.venv/bin/python scripts/verify_qmo_roster_example.py` from the repository root. Requires the existing local uploaded database and `data/simulated/roster_35.csv`. It creates an isolated temporary database and writes JSON/Excel artifacts there.

Evidence: [complete example](verification/qmo-roster-example.json), [boundary comparisons](verification/peak-boundaries.json).

## Final checks

200 backend tests passed, 15 roster browser tests passed, 10 Admin upload browser tests passed, TypeScript passed, and git diff whitespace checks passed. No commit was created during verification.

## PR checklist completion

Both root-path and `/staging` production frontend builds passed in an isolated copy. All 25 browser tests passed against the production `/staging` server. Six workflow/publishing-rule tests passed. Release metadata is updated to 1.1.0-rc.2 in VERSION and CHANGELOG together. Backup/rollback documentation and an isolated staging-schema restore rehearsal are included. CI backend test working directory and staging-prefixed browser link assertions were corrected.

Local versions: Node 20.20.2 and Python 3.14.4. GitHub uses Node 24/Python 3.12 and clean pinned dependencies; its final `Validate` job remains authoritative and has not been asserted green. [Prepared PR description](PR-SHIFT-ROSTER.md). No commit or push was performed during verification. The subsequent request to document, commit and push is recorded in [today’s work log](WORKLOG-2026-09-17.md); no merge or deployment is authorized.
