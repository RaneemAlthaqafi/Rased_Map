## Change

What changes for the user, and why?

## Target

- [ ] Feature/fix into `staging` (normal workflow).
- [ ] Reviewed promotion/hotfix into `production` (no automatic deployment).

## Verification

- [ ] `Validate` is green; relevant tests and UI/API checks recorded below.
- [ ] No credentials, runtime databases or unrelated local files are included.
- [ ] Data/schema changes include backup and rollback instructions, if applicable.
- [ ] Release changes update `VERSION` and `CHANGELOG.md` together.

Test evidence / known limitations:

For a production promotion, use a merge commit, record Staging acceptance evidence
and obtain explicit production publication/deployment approval separately.
