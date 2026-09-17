## Change

Administrators can review the selected port's Employee staffing, edit it directly or preview/save a validated roster CSV, and generate/export a monthly roster from a dedicated Arabic/English page. Employee totals and productivity are shared inputs, while work/rest cycles, reference dates and rotation overrides remain roster settings. Daily and per-shift coverage expose shortages instead of hiding them behind another shift's surplus.

Map, QMO and roster use forecast-based peak detection with the same configured threshold and QMO-compatible rounding. Capacity uploads now preserve unrelated ports. The Arabic QMO label is تخطيط الطاقة التشغيلية.

## Target

- [x] Feature/fix into `staging` (normal workflow).
- [ ] Reviewed promotion/hotfix into `production` (not applicable to this PR; no deployment authorized).

## Verification

- [ ] `Validate` is green. Local checks are recorded below; leave unchecked until GitHub reports success for the final pushed commit.
- [x] Proposed changes reviewed: no credentials, runtime databases or unrelated local files included. Repeat against the final staged diff before committing.
- [x] Data/schema changes include backup and rollback instructions: [migration runbook](QMO-ROSTER-MIGRATION.md), including a successful isolated staging-schema backup/migration/restore rehearsal.
- [x] Release changes update `VERSION` and `CHANGELOG.md` together: `1.1.0-rc.2`.

### Test evidence

- 200 backend tests passed.
- Six actual workflow/publishing-rule tests passed; production publication remains explicitly gated.
- TypeScript check passed.
- Root-path and `/staging` production frontend builds passed in an isolated copy.
- All 25 browser checks passed on the production `/staging` build (10 Admin upload + 15 roster).
- Complete Al Raqee September example: 2,880 forecast rows, 5,760 QMO lane results, 120 daily metrics and 90 shift summaries. Compared metrics matched staging and pre-review HEAD exactly on these inputs. Fixed roster: 80 anonymous slots and 2,400 assignments with no coverage gaps; repeat generation and Arabic Excel passed.
- CSV preview/rejection preserved saved data; editing invalidated derived results; existing scenario snapshots stayed independent.
- Release metadata, whitespace checks and proposed-file scan passed.

[Detailed evidence](QMO-ROSTER-VERIFICATION.md) · [JSON comparison](verification/qmo-roster-example.json) · [migration rehearsal](verification/migration-rehearsal.json)

### Known limitations and review decisions

- Rotation preserves the selected cycle but does not guarantee coverage. The 6/4/2 sample produced 92 rotating coverage warnings; fixed shifts covered it. This is a planning feature, not a complete personnel system with individual leave/skills.
- Explicit hourly forecasts take priority over inconsistent RATIO values in the reviewed peak implementation. Original QMO preferred RATIO × 24. The normal example matches, but conflicting-input behavior changes; reviewers must accept this documented rule before merge. Two-decimal threshold rounding is preserved.
- New Employee and roster CSV headers are stricter. Complete legacy missing totals using approved workforce counts before generation.
- Map day/direction filters and roster all-date/lane aggregation can produce different peak times despite sharing a formula.
- Local verification used Node 20.20.2 and Python 3.14.4; CI uses Node 24 and Python 3.12. Local verification does not replace GitHub's clean dependency installation and pinned CI runtime. The authoritative `Validate` status must be checked on the final commit.

For a later production promotion, use a merge commit, attach acceptance evidence from the deployed Staging commit, and obtain explicit production publication/deployment approval separately. This feature PR grants none of those approvals.
