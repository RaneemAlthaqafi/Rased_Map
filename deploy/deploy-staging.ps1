[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)]
    [string]$ImageTag,

    [string]$ImageNamespace = "raneemalan",

    [int]$FrontendPort = 18080,

    [int]$BackendPort = 13000,

    [switch]$AllowMetadataMismatch
)

$ErrorActionPreference = "Stop"

$deployDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$composeFile = Join-Path $deployDir "compose.staging.yml"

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

Write-Host "Deploying staging image tag $ImageNamespace/rased-*:$ImageTag"

$env:RASED_IMAGE_NAMESPACE = $ImageNamespace
$env:RASED_IMAGE_TAG = $ImageTag
$env:RASED_STAGING_FRONTEND_PORT = [string]$FrontendPort
$env:RASED_STAGING_BACKEND_PORT = [string]$BackendPort

docker compose --project-name rased-staging -f $composeFile pull
Assert-LastExit "docker compose pull rased-staging"

docker compose --project-name rased-staging -f $composeFile run --rm data-permissions
Assert-LastExit "docker compose run data-permissions"

docker compose --project-name rased-staging -f $composeFile up -d --remove-orphans
Assert-LastExit "docker compose up rased-staging"

$version = Wait-JsonEndpoint "http://127.0.0.1:$FrontendPort/staging/api/build-version"
$version | ConvertTo-Json -Depth 5 | Write-Host

if (-not $AllowMetadataMismatch -and $version.image_tag -and $version.image_tag -ne $ImageTag) {
    throw "Started image reports tag '$($version.image_tag)', expected '$ImageTag'."
}

Write-Host "Staging is ready at http://127.0.0.1:$FrontendPort/staging/rased"
