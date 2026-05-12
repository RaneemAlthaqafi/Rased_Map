# Rased Deployment Runbook

This repository is the development source of truth. The production machine is a
locked-down deployment host only. It does not need GitHub access, GitHub
credentials, or a GitHub Actions runner. It only needs Docker registry access
to pull approved images.

## Flow

1. Developer pushes to `main`.
2. `Build Images` validates backend/frontend, builds Docker images, and pushes:
   - `raneemalan/rased-backend:sha-<commit12>`
   - `raneemalan/rased-frontend:sha-<commit12>`
   - `main` and `latest` convenience tags
3. The government machine can keep the current development stack on:
   - `http://<server-ip>:8080/rased`
   - backend API on `http://<server-ip>:3000/api/health`
4. The machine can also poll the Docker registry `staging` tag and update:
   - `http://<server-ip>:18080/`
5. After validation, run `Promote Production` manually in GitHub with the same
   `sha-<commit12>` image tag. This only retags the already-tested images as
   `production`.
6. The production machine polls the Docker registry `production` tag and
   updates production using blue-green slots behind Caddy on:
   - `http://<server-ip>/`
   - or an internal DNS name such as `http://rased/`

## Required GitHub configuration

Repository secrets:

- `DOCKERHUB_USERNAME`
- `DOCKERHUB_TOKEN`

Repository variables:

- `DOCKERHUB_NAMESPACE`: default `raneemalan`
- `RASED_SITE_ADDRESS`: default `:80`
- `RASED_HTTP_PORT`: default `80`
- `RASED_HTTPS_PORT`: default `443`
- `RASED_STAGING_FRONTEND_PORT`: default `18080`
- `RASED_STAGING_BACKEND_PORT`: default `13000`

GitHub environments:

- `production`: require approval before deployment.

## Production host prerequisites

Install Docker Desktop or Docker Engine with Compose v2. GitHub CLI and GitHub
Actions runner are not required on this machine.

If Docker Hub images are private, sign in once on the production machine:

```powershell
docker login
```

## First-time production host setup

From an elevated PowerShell session:

```powershell
cd C:\Rased
docker network create rased-edge
.\deploy\install-polling-tasks.ps1 -ImageNamespace raneemalan
```

Open Windows Firewall for the production link:

```powershell
New-NetFirewallRule -DisplayName "Rased Production HTTP" -Direction Inbound -Protocol TCP -LocalPort 80 -Action Allow
New-NetFirewallRule -DisplayName "Rased Staging HTTP" -Direction Inbound -Protocol TCP -LocalPort 18080 -Action Allow
```

If port `80` is blocked by policy, set repository variable `RASED_HTTP_PORT` to
an approved port and use that port in the link.

## Manual commands

Deploy staging:

```powershell
.\deploy\deploy-staging.ps1 -ImageTag staging -ImageNamespace raneemalan -AllowMetadataMismatch
```

Update the current development stack on ports `8080` and `3000`:

```powershell
.\deploy\update-development.ps1 -ImageTag latest -ImageNamespace raneemalan
```

Each deployment stack includes a one-shot `data-permissions` service. It runs as
root before the backend starts, fixes `/app/data` ownership to the backend app
user, and prevents old Docker volumes from causing upload `PermissionError`
failures after image updates.

Deploy production with blue-green:

```powershell
.\deploy\deploy-slot.ps1 -ImageTag production -ImageNamespace raneemalan -AllowMetadataMismatch
```

Run the registry poller once:

```powershell
.\deploy\poll-registry-and-deploy.ps1 -Channel latest -Mode development -ImageNamespace raneemalan
.\deploy\poll-registry-and-deploy.ps1 -Channel staging -Mode staging -ImageNamespace raneemalan
.\deploy\poll-registry-and-deploy.ps1 -Channel production -Mode production -ImageNamespace raneemalan
```

Switch back to the other already-running slot:

```powershell
.\deploy\switch-slot.ps1 -Slot blue
.\deploy\switch-slot.ps1 -Slot green
```

Check the exact build served to users:

```powershell
Invoke-WebRequest http://127.0.0.1/api/build-version -UseBasicParsing | Select-Object StatusCode,Content
Invoke-WebRequest http://127.0.0.1:18080/api/build-version -UseBasicParsing | Select-Object StatusCode,Content
```
