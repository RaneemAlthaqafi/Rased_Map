[CmdletBinding()]
param(
    [ValidateSet("latest", "staging", "production")]
    [string]$Channel = "staging",

    [ValidateSet("development", "staging", "production")]
    [string]$Mode = "staging",

    [string]$ImageNamespace = "raneemalan",

    [int]$StagingFrontendPort = 18080,

    [int]$StagingBackendPort = 13000,

    [string]$SiteAddress = ":80",

    [int]$HttpPort = 80,

    [int]$HttpsPort = 443,

    [switch]$StopOldSlot
)

$ErrorActionPreference = "Stop"

$deployDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$stateFile = Join-Path $deployDir ".registry-$Mode-$Channel.state"
$logDir = Join-Path $deployDir "logs"
New-Item -ItemType Directory -Force -Path $logDir | Out-Null
$logFile = Join-Path $logDir "poll-$Mode-$Channel.log"

function Write-Log([string]$Message) {
    $line = "$(Get-Date -Format o) $Message"
    Add-Content -Path $logFile -Value $line -Encoding utf8
    Write-Host $line
}

function Invoke-DockerPull([string]$Image) {
    Write-Log "Pulling $Image"
    docker pull $Image | ForEach-Object { Write-Log $_ }
    if ($LASTEXITCODE -ne 0) {
        throw "docker pull failed for $Image with exit code $LASTEXITCODE"
    }
}

function Get-ImageId([string]$Image) {
    $id = docker image inspect $Image --format "{{.Id}}"
    if ($LASTEXITCODE -ne 0 -or [string]::IsNullOrWhiteSpace($id)) {
        throw "Could not inspect $Image"
    }
    return $id.Trim()
}

$backendImage = "$ImageNamespace/rased-backend:$Channel"
$frontendImage = "$ImageNamespace/rased-frontend:$Channel"

try {
    Invoke-DockerPull $backendImage
    Invoke-DockerPull $frontendImage

    $backendId = Get-ImageId $backendImage
    $frontendId = Get-ImageId $frontendImage
    $currentState = "backend=$backendId`nfrontend=$frontendId"
    $previousState = if (Test-Path $stateFile) { Get-Content $stateFile -Raw } else { "" }

    if ($previousState.Trim() -eq $currentState.Trim()) {
        Write-Log "No image change for $Mode/$Channel"
        exit 0
    }

    Write-Log "Image change detected for $Mode/$Channel"

    if ($Mode -eq "development") {
        & (Join-Path $deployDir "update-development.ps1") `
            -ImageTag $Channel `
            -ImageNamespace $ImageNamespace
    } elseif ($Mode -eq "staging") {
        & (Join-Path $deployDir "deploy-staging.ps1") `
            -ImageTag $Channel `
            -ImageNamespace $ImageNamespace `
            -FrontendPort $StagingFrontendPort `
            -BackendPort $StagingBackendPort `
            -AllowMetadataMismatch
    } else {
        $deployArgs = @(
            "-ImageTag", $Channel,
            "-ImageNamespace", $ImageNamespace,
            "-SiteAddress", $SiteAddress,
            "-HttpPort", $HttpPort,
            "-HttpsPort", $HttpsPort,
            "-AllowMetadataMismatch"
        )
        if ($StopOldSlot) {
            $deployArgs += "-StopOldSlot"
        }
        & (Join-Path $deployDir "deploy-slot.ps1") @deployArgs
    }

    if ($LASTEXITCODE -ne 0) {
        throw "Deploy command failed with exit code $LASTEXITCODE"
    }

    Set-Content -Path $stateFile -Value $currentState -Encoding ascii
    Write-Log "Deploy complete for $Mode/$Channel"
} catch {
    Write-Log "ERROR: $($_.Exception.Message)"
    throw
}
