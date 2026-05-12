[CmdletBinding()]
param(
    [string]$ImageTag = "latest",
    [string]$ImageNamespace = "raneemalan"
)

$ErrorActionPreference = "Stop"

$deployDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$composeFile = Join-Path $deployDir "compose.development.yml"

function Assert-LastExit([string]$Action) {
    if ($LASTEXITCODE -ne 0) {
        throw "$Action failed with exit code $LASTEXITCODE"
    }
}

function Wait-JsonEndpoint([string]$Url, [int]$TimeoutSeconds = 180) {
    $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
    $lastError = $null
    while ((Get-Date) -lt $deadline) {
        try {
            $response = Invoke-WebRequest $Url -UseBasicParsing -TimeoutSec 10
            if ($response.StatusCode -ge 200 -and $response.StatusCode -lt 300) {
                return $response.Content | ConvertFrom-Json
            }
        } catch {
            $lastError = $_.Exception.Message
        }
        Start-Sleep -Seconds 3
    }
    throw "Timed out waiting for $Url. Last error: $lastError"
}

$env:RASED_IMAGE_NAMESPACE = $ImageNamespace
$env:RASED_DEV_IMAGE_TAG = $ImageTag

Write-Host "Updating development stack from $ImageNamespace/rased-*:$ImageTag"
docker compose --project-name rased -f $composeFile pull
Assert-LastExit "docker compose pull rased"

docker compose --project-name rased -f $composeFile run --rm data-permissions
Assert-LastExit "docker compose run data-permissions"

docker compose --project-name rased -f $composeFile up -d --remove-orphans
Assert-LastExit "docker compose up rased"

$version = Wait-JsonEndpoint "http://127.0.0.1:8080/api/build-version"
$version | ConvertTo-Json -Depth 5 | Write-Host

Write-Host "Development is ready at http://<server-ip>:8080/rased"
