# Rased

Arabic/English border-port operations platform: traffic forecasts, alerts, events,
resource information and account activity. QMO improvements are validated in
Staging before promotion to Production.

## Branches and Versions

### Scheduled data synchronization

Six approved producer inputs can be imported without the admin UI through authenticated
backend APIs. Daily: 10:00 Riyadh; weekly: Tuesday 10:00; events: month-start 10:00.
History is retained, matching keys are updated, and raw files/prior values are archived.
See [Windows automation and deployment](backend/automation/README.md).
Installation is a one-time interactive operation on the deployment host; scheduled runs
are unattended. Source publication is not evidence that the shared host has been updated.

| Branch | Purpose | Version | Shared URL |
| --- | --- | --- | --- |
| `production` | Approved production source baseline | `v1.0.0` | `http://10.200.111.15:8080/` |
| `staging` | Integration and acceptance testing; default branch | `v1.1.0-rc.1` | `http://10.200.111.15:8080/staging/` |
| `feature/<task>` or `fix/<task>` | Short-lived work from `staging`; PR back to `staging` | No release | Local development |
| `hotfix/<task>` | Urgent production fix from `production`; PR to `production`, then merge back to `staging` | Next patch | Validate before deployment |

There is **no separate `development` branch**. Development is work on a feature
branch, not another copy of the application. `main` and older feature branches
are historical references, not deployment targets. Do not base new work on them.

The root [VERSION](VERSION) is the release identifier for this checkout. The
frontend's private npm package version and FastAPI metadata are not deployment
identifiers. A GitHub Release records source; it does **not** deploy a server.
Check running versions through `/api/build-version` or `/staging/api/build-version`.
See [CHANGELOG.md](CHANGELOG.md).

## Everyday Workflow

Run these commands in a **clean checkout**. Commit your work on its current branch
first, or use a separate worktree; do not reset an existing dirty directory.

```powershell
git fetch origin
git switch staging
git pull --ff-only origin staging
git switch -c feature/short-task-name
# Make and test the change, then stage only the intended files.
git add path/to/changed-file
git commit -m "Describe the change"
git push -u origin HEAD
gh pr create --base staging
```

Review and merge the PR after `Validate` passes. This builds Staging images only.
After acceptance testing, open a **merge-commit PR** from `staging` to `production`.
Update `VERSION` and `CHANGELOG.md` for the release. Do not squash promotions
between the two long-lived branches. Release and production publication are
separate, explicit actions described in [Version Control](docs/VERSION-CONTROL.md).

## Build and Deployment

One workflow, **Rased Platform**, validates PRs and canonical branch pushes.
Only `staging` automatically publishes the `:staging` Docker tags. Production
publication requires a manual run on `production`, explicit confirmation and a
published stable release at the exact commit. Old publishing workflows are
disabled repository-wide, including copies still present on historical branches.

Docker images also have commit-specific tags for repeatable deployment/rollback:

- Backend and supporting services: `raneemalan/rased-<service>:sha-<12-character-sha>`.
- Staging frontend: `raneemalan/rased-frontend:sha-<12-character-sha>-staging`.
- Production frontend: `raneemalan/rased-frontend:sha-<12-character-sha>`.

The two frontends are **different builds**: Staging uses `/staging`, Production
uses the root path. Never retag a Staging frontend as Production. Do not treat
`:latest` as the development environment. Deployment on the second Windows
device uses Docker, not a GitHub checkout; no server update is part of branch
organization. See the [deployment runbook](docs/rased_deployment_runbook.md) and
[current release procedure](docs/VERSION-CONTROL.md#releasing-and-deploying).

## Stack and Local Development

Staging QMO: `http://10.200.111.15:8080/staging/qmo`.
See [QMO workflow](docs/QMO-WORKFLOW.md) and the
[frontend-only updater](deploy/README-staging-frontend-update.md).

- Next.js 16, React 19, TypeScript, Tailwind CSS, Leaflet and LightningChart.
- Python, FastAPI, pandas and SQLite persistence (authentication, activity, QMO).
- Docker Compose, Caddy reverse proxy and GitHub Actions.
- Arabic/RTL and English/LTR through the existing localization system.

Use the versions pinned in `frontend/package-lock.json` and
`backend/requirements.txt`; do not upgrade dependencies while setting up.

Backend, in a dedicated terminal:

```powershell
py -3 -m venv backend/.venv
./backend/.venv/Scripts/Activate.ps1
python -m pip install -r backend/requirements.txt
cd backend
python -m uvicorn app.main:app --reload --port 8000
```

Frontend, in another terminal:

```powershell
cd frontend
npm ci
$env:RASED_BACKEND_URL = "http://127.0.0.1:8000"
npm run dev
```

Open `http://localhost:3000/rased`. Use locally configured accounts/data, never
copy production passwords or databases into Git. Check the existing configuration
and example environment files before enabling optional services.

## Repository Layout

```text
frontend/   Next.js routes, Rased features, localization and static assets
backend/    FastAPI routes, services, persistence and backend tests
edge/       Caddy gateway
ingestor/   Operational data ingestion
rpa_exporter/  Source-system export integration
deploy/     Compose files and deployment utilities
ops/        Operational scripts, where available in the branch
docs/       Product, API, deployment and release documentation
.github/    One active platform workflow
VERSION     Application release version
CHANGELOG.md  Release history
```

Forecasts, actuals and events are loaded through backend data services. Persistent
volumes and runtime datasets are not source-code branches. Do not commit `.env`,
credentials, SQLite files, generated dependency folders or local worktrees.

For the migration inventory, pending contributions, verification and recovery,
see [docs/VERSION-CONTROL.md](docs/VERSION-CONTROL.md). Older deployment documents
describe historical setups; this README and that procedure define current rules.

### Admin resource defaults

In `/admin`, use **Port Capacity & Employee Defaults** to upload `real_port` and/or
`real_employee` CSV files (UTF-8, up to 10 MB per file). The form lists the required
columns. Each selected file replaces its complete baseline dataset across all
ports, so include every port you want to retain. Both files are validated before
saving and are committed together; invalid uploads leave existing inputs intact.
Uploaded defaults persist in the QMO database and are used by new scenarios.
Existing custom scenarios retain their settings. Baseline calculation results are
cleared after an upload; select the baseline and recalculate in `/qmo` to refresh
operational results.

The multipart endpoint is `POST /api/upload/qmo-resources`, with optional file
fields `real_port` and `real_employee` (at least one required).
