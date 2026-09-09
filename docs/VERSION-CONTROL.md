# Version Control and Release Procedure

Decision date: 2026-09-09. Scope: organize existing source and image publication,
without changing application behavior, credentials, databases or running services.

## Decision and Research

Use two long-lived branches (`staging`, `production`) and short-lived task
branches. No extra `develop` branch, per-version branches or release automation
framework is needed. `staging` is the default so new work starts with current
integration code. Production remains isolated until reviewed promotion.

- [GitHub flow](https://docs.github.com/en/get-started/using-github/github-flow)
  supports short-lived branches, focused commits, review and checks. We adapt it
  to two persistent environments; this is a project decision, not a GitHub rule.
- [Semantic Versioning](https://semver.org/) separates fixes, compatible features
  and breaking changes. No remote tags or releases existed at inspection time;
  the first recorded production baseline is `v1.0.0`, not an invented `prodv1.1`.
- [GitHub Releases](https://docs.github.com/en/repositories/releasing-projects-on-github/about-releases)
  attach release notes to version tags. Staging uses `v1.1.0-rc.1` because it adds
  functionality awaiting production acceptance, not a second production release.
- [Protected branches](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches)
  can require PR checks and prevent destructive updates. This private repository's
  current plan returned HTTP 403: "Upgrade to GitHub Pro or make this repository
  public". Do NOT make it public. Upgrade the plan to enforce branch rules.

## Before and After

| Source before organization | Inspected head | Disposition |
| --- | --- | --- |
| `main` | `95f566b72f38` | Production baseline; preserve as historical reference |
| `fix/qmo-calculation-performance-ux` | `4b0dbe47397c` | Latest integrated Staging source |
| `feature/rased-dashboard-refactor` | `f9c9af528ddd` | Already an ancestor of latest Staging |
| `feature/login-auth-staging` | `25c63c09a9b9` | Already included in Staging history |
| `feature/raased-v0.2` | `a8b362f76f21` | Already included; old image publisher disabled |
| `qmo-api` | `fed7e4a742e5` | Already included in Staging history |
| `codex/on-prem-ingestor-upload-safety` | `cf09d9d92814` | Already included in Staging history |
| `feat/qmo-admin` / PR #4 | `a1a8f6e26de0` | Adapted by integration `06af9f1`; do not re-merge obsolete UI/auth logic |
| `feat/upload-qmo-config` | `0b2d6880d9de` | Separate unreviewed upload change; preserved, not automatically released |
| `feature/rased-production-deployment` / draft PR #2 | `86de7d66b6a1` | Historical deployment experiments; preserved, not a second production source |
| `ops/production-admin-users` | `db734c33a0a0` | Standalone account-maintenance utility; preserved, not executed or silently released |

Old branches and open PRs are retained, not deleted or force-updated. Port remaining
valid contributions through a new branch from `staging`, review and test them.
Blindly merging old PR #4 would bypass the adapted integration. Uncommitted local
newsletter assets, backend edits and other work in the original desktop worktree
remain untouched and are not represented as released software.

Production and Staging had equivalent changes with different commit identities
(previous cherry-picks). The integration merge records their common history while
preserving current Staging application files. Latest QMO code is not moved into
the production baseline during this organization.

```text
feature/<task> --PR--> staging --reviewed merge PR--> production
                         |                             |
                  v1.1.0-rc.1                       v1.0.0
                  /staging/...                       /...
```

## Version Rules

- `VERSION` contains the version without `v`; the Git tag adds `v`.
- Fix only: `1.0.1`. Compatible feature: `1.1.0`. Breaking contract: `2.0.0`.
- Candidates: `1.1.0-rc.1`, `1.1.0-rc.2`; then reviewed stable `1.1.0`.
- Contract: existing HTTP consumers, authentication/port scope and persistent data
  compatibility. Breaking changes need explicit migration/release notes.
- Never move or overwrite a published tag. A changed release gets a new version.
- Keep `VERSION` and `CHANGELOG.md` in the same change. npm/FastAPI metadata
  versions are not the platform release source of truth.

## Checks and Image Ownership

`.github/workflows/platform.yml` is the sole active validation/image workflow.
It runs backend tests, the production frontend build, type checks, and the
`/staging` frontend build. PRs validate only and cannot publish images.

Only a push to `staging` automatically builds image tags `:staging` and
`sha-<12-sha>` (`-staging` suffix on frontend). Production pushes only validate.
Tags and release creation do not trigger image publication.

Production publication is manual, on `production`, with `publish_production=true`.
The workflow requires a stable `VERSION`, a non-draft/non-prerelease GitHub Release
named `v<VERSION>` whose tag resolves to exactly the checked-out commit. It builds
the root-path frontend; it never promotes a `/staging` frontend image.

Legacy workflow IDs disabled repository-wide during migration:

| ID | Workflow |
| --- | --- |
| `275398591` | Build Images |
| `297297210` | Build raased v0.2 |
| `275398735` | CI |
| `313668887` | Promote Production |

Disabling IDs prevents old copies on historical branches from publishing shared
image tags. Small manual-only, skipped stubs retain these workflow IDs in the
canonical branches; removing the files makes GitHub mark their IDs as deleted.
Do not re-enable them. Workflow guards are not branch protection:
maintainers can still edit workflows/push directly on the current plan. After
upgrading, require PRs, one approval and `Validate` on both branches; block force
pushes and deletion. Require a `production` environment reviewer where supported.
Do not store new credentials in Git.

## Releasing and Deploying

1. Feature/fix PR into `staging`; require a green `Validate` check and review.
2. Deploy matching commit-specific Staging images using the existing runbook.
   Back up persistent data before backend/schema changes. Test the shared URL,
   role restrictions and persistence.
3. Open a merge-commit PR `staging` -> `production`; review its complete diff.
   Include stable `VERSION` and notes. Do not squash long-lived branch promotions.
4. Create an annotated `v<VERSION>` tag on the approved production commit, push
   that tag, then create a GitHub Release with `gh release create --verify-tag`.
   Candidates use a prerelease tag/release on `staging` instead.
5. Only with explicit production publication approval, run **Rased Platform** on
   `production` and enable `publish_production`. Not for routine Staging updates.
6. After a green image build, deploy pinned images on the second device. An image
   push or Release is not runtime deployment. Verify `/api/build-version`, backend
   health/metadata and the application flow.
7. Record release, SHA, image digests, configuration/data backups and deployed
   time in the deployment record. Never put secrets there.

The shared machine has no GitHub access; it does not need to switch branches.
Frontend-only Staging updates can use the existing one-command updater distributed
inside the frontend image; its runbook is on `staging` at
`deploy/README-staging-frontend-update.md`. Backend changes require the full checked
deployment procedure, not that frontend-only command.

## Verification and Recovery

```powershell
git fetch origin --tags
git ls-remote --heads origin staging production
git show origin/staging:VERSION
git show origin/production:VERSION
gh release list --repo RaneemAlthaqafi/Rased_Map
gh workflow list --repo RaneemAlthaqafi/Rased_Map --all
```

Application provenance (organization changes only docs/CI/version files):

```powershell
git diff --exit-code 95f566b72f38 production -- frontend backend edge ingestor rpa_exporter
git diff --exit-code 4b0dbe47397c staging -- frontend backend edge ingestor rpa_exporter
```

Recover code with a reviewed `git revert`, not a reset/force-push. Roll back a
server to its recorded prior image/digest; restore a database backup only when
required by a documented migration. Keep both database backups. This organization
requires no database restore or restart. Historical branches and SHAs above remain
available for reference.

The local-only branch `staging/dashboard-decision-hierarchy` was renamed to
`archive/staging-dashboard-decision-hierarchy` without changing its commit. Git
cannot keep both `staging` and `staging/...` as local branch names. This rename
preserves the old work while freeing the canonical name.
