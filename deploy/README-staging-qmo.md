# Staging QMO Data Mount

The gateway compose file exposes QMO files to the staging backend at `/app/qmo-data`
through `RASED_QMO_DATA_DIR`. Production services do not mount this volume.

By default, staging uses an empty read-only Docker volume named
`rased-staging-qmo-empty`, so local and staging deployments still start when the
QMO share is unavailable.

On the staging or fulfillment machine, set `RASED_QMO_HOST_DIR` in
`deploy/.env.gateway` only when the machine can access the share:

```dotenv
RASED_QMO_HOST_DIR=\\prdfls\Data and analytics\DnA-AA\AA-project-Master Works\1-Sprint one deliverables\03 - UC's Operations\Use Case 3 - QMO\Output_V1
RASED_QMO_VOLUME_NAME=rased-staging-qmo-data
RASED_QMO_VOLUME_EXTERNAL=true
```

Before updating staging, create the bind-backed Docker volume only when the share
exists. If the path is missing, leave Compose on the empty fallback volume.

```powershell
cd "C:\Users\USER\OneDrive - Nabeh\Desktop\Rassed_Map"

$envFile = ".\deploy\.env.gateway"
$qmoHost = "\\prdfls\Data and analytics\DnA-AA\AA-project-Master Works\1-Sprint one deliverables\03 - UC's Operations\Use Case 3 - QMO\Output_V1"
$useQmoVolume = $false

if (-not (Test-Path -LiteralPath $envFile)) {
    Copy-Item .\deploy\.env.gateway.example $envFile
}

if (Test-Path -LiteralPath $qmoHost) {
    docker volume inspect rased-staging-qmo-data *> $null
    if ($LASTEXITCODE -ne 0) {
        docker volume create `
            --name rased-staging-qmo-data `
            --opt type=none `
            --opt o=bind `
            --opt device="$qmoHost"
    }

    if ($LASTEXITCODE -eq 0) {
        $useQmoVolume = $true
    } else {
        Write-Warning "QMO Docker volume could not be prepared; staging backend will start without QMO files."
    }
} else {
    Write-Warning "QMO path is unavailable; staging backend will start without QMO files."
}

if ($useQmoVolume) {
    $env:RASED_QMO_HOST_DIR = $qmoHost
    $env:RASED_QMO_VOLUME_NAME = "rased-staging-qmo-data"
    $env:RASED_QMO_VOLUME_EXTERNAL = "true"
} else {
    Remove-Item Env:\RASED_QMO_HOST_DIR -ErrorAction SilentlyContinue
    $env:RASED_QMO_VOLUME_NAME = "rased-staging-qmo-empty"
    $env:RASED_QMO_VOLUME_EXTERNAL = "false"
}

docker compose --env-file $envFile -f .\deploy\compose.gateway.yml config
docker compose --env-file $envFile -f .\deploy\compose.gateway.yml pull staging-backend staging-frontend edge
docker compose --env-file $envFile -f .\deploy\compose.gateway.yml up -d --no-deps staging-backend
docker compose --env-file $envFile -f .\deploy\compose.gateway.yml up -d --no-deps staging-frontend
docker compose --env-file $envFile -f .\deploy\compose.gateway.yml up -d --no-deps edge
```
