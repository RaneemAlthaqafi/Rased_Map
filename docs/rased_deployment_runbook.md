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
   - `raneemalan/rased-frontend:sha-<commit12>-staging`
   - `raneemalan/rased-edge:sha-<commit12>`
   - `production`, `staging`, `main`, and `latest` convenience tags
3. The locked-down host exposes one external port, `8080`, through the edge
   proxy:
   - Production: `http://<server-ip>:8080/rased`
   - Staging: `http://<server-ip>:8080/staging/rased`
4. Staging and production are separate backend/frontend stacks with separate
   Docker volumes:
   - `rased-prod-data`
   - `rased-staging-data`
5. After validation, run `Promote Production` manually in GitHub with the same
   `sha-<commit12>` image tag. This only retags the already-tested images as
   `production`.

## Required GitHub configuration

Repository secrets:

- `DOCKERHUB_USERNAME`
- `DOCKERHUB_TOKEN`

Repository variables:

- `DOCKERHUB_NAMESPACE`: default `raneemalan`
- `RASED_GATEWAY_PORT`: default `8080`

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

The current locked-down host already allows inbound `8080`. Do not use
`docker compose down -v`; volumes hold the uploaded Rased data.

If replacing the old single-environment stack, stop only the old containers:

```powershell
docker stop rased-frontend rased-backend 2>$null
docker rm rased-frontend rased-backend rased-data-permissions 2>$null
```

Copy the current data volume into the new isolated production and staging
volumes once:

```powershell
docker volume create rased-prod-data
docker volume create rased-staging-data
docker run --rm --entrypoint /bin/sh -u 0 `
  -v rased_rased-data:/source:ro `
  -v rased-prod-data:/prod `
  -v rased-staging-data:/staging `
  raneemalan/rased-backend:latest `
  -lc "cp -an /source/. /prod/ && cp -an /source/. /staging/ && chown -R 10001:10001 /prod /staging && chmod -R u+rwX,g+rwX /prod /staging"
```

## Manual commands

Run the one-port production/staging gateway:

```powershell
docker compose -f .\deploy\compose.gateway.yml pull
docker compose -f .\deploy\compose.gateway.yml up -d --remove-orphans
```

Each deployment stack includes a one-shot `data-permissions` service. It runs as
root before the backend starts, fixes `/app/data` ownership to the backend app
user, and prevents old Docker volumes from causing upload `PermissionError`
failures after image updates.

Refresh the gateway after GitHub Actions publishes new images:

```powershell
docker compose -f .\deploy\compose.gateway.yml pull
docker compose -f .\deploy\compose.gateway.yml up -d --force-recreate --remove-orphans
```

Check the exact build served to users:

```powershell
Invoke-WebRequest http://127.0.0.1:8080/api/build-version -UseBasicParsing | Select-Object StatusCode,Content
Invoke-WebRequest http://127.0.0.1:8080/staging/api/build-version -UseBasicParsing | Select-Object StatusCode,Content
```
