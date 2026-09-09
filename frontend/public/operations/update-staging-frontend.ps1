[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)]
    [ValidatePattern('^[0-9a-f]{12,40}$')]
    [string]$Commit,
    [string]$DeploymentDirectory = 'C:\Rased'
)

$ErrorActionPreference = 'Stop'
$elapsed = [Diagnostics.Stopwatch]::StartNew()

function Invoke-Docker {
    & docker @args
    if ($LASTEXITCODE -ne 0) { throw "Docker failed: $($args -join ' ')" }
}

function Wait-StagingVersion {
    $deadline = (Get-Date).AddSeconds(120)
    $lastIssue = 'The service has not responded yet.'
    do {
        try {
            $version = Invoke-RestMethod "http://localhost:8080/staging/api/build-version?v=$Commit" -TimeoutSec 5
            if (([string]$version.git_sha).StartsWith($Commit)) { return $version }
            $lastIssue = "Received build $($version.git_sha)."
        } catch { $lastIssue = $_.Exception.Message }
        Start-Sleep -Seconds 2
    } while ((Get-Date) -lt $deadline)
    throw "Staging did not report build $Commit. $lastIssue"
}

$directory = (Resolve-Path -LiteralPath $DeploymentDirectory).Path
$composeFile = Join-Path $directory 'docker-compose.yml'
if (-not (Test-Path -LiteralPath $composeFile)) { throw "Compose file not found: $composeFile" }

# Reuse the running deployment's project name and existing authentication/network settings.
$running = @(Invoke-Docker inspect rased-staging-frontend | ConvertFrom-Json)[0]
if ($running.Config.Labels.'com.docker.compose.service' -ne 'staging-frontend') {
    throw 'The running container is not the Staging frontend service.'
}
$project = $running.Config.Labels.'com.docker.compose.project'
if (-not $project) { throw 'The running Staging Compose project could not be identified.' }
$baseArgs = @('compose', '--project-name', $project, '-f', $composeFile)
$services = @(Invoke-Docker @baseArgs config --services)
if ($services -notcontains 'staging-frontend') { throw 'Staging frontend service not found in Compose.' }

$shortSha = $Commit.Substring(0, 12)
$image = "raneemalan/rased-frontend:sha-$shortSha-staging"
Write-Host "Downloading Staging frontend $shortSha..."
Invoke-Docker pull $image

$stamp = Get-Date -Format 'yyyyMMdd-HHmmss-fff'
$backupDir = Join-Path $directory "backups\staging-frontend-$stamp"
New-Item -ItemType Directory -Path $backupDir -Force | Out-Null
Copy-Item -LiteralPath $composeFile -Destination (Join-Path $backupDir 'docker-compose.yml')
$rollbackImage = "raneemalan/rased-frontend:staging-rollback-$stamp"
Invoke-Docker tag $running.Image $rollbackImage
$rollbackImage | Set-Content -LiteralPath (Join-Path $backupDir 'previous-image.txt') -Encoding ASCII

# Persist an image-only override; do not change the original Compose file or other services.
$overrideFile = Join-Path $directory 'staging-frontend-image.json'
if (Test-Path -LiteralPath $overrideFile) {
    Copy-Item -LiteralPath $overrideFile -Destination (Join-Path $backupDir 'previous-override.json')
}
@{ services = @{ 'staging-frontend' = @{ image = $image } } } |
    ConvertTo-Json -Depth 5 |
    Set-Content -LiteralPath $overrideFile -Encoding ASCII
$composeArgs = $baseArgs + @('-f', $overrideFile)

Write-Host 'Updating Staging frontend...'
Invoke-Docker @composeArgs up -d --no-deps --pull never staging-frontend
$version = Wait-StagingVersion
Write-Host "Staging verified: $($version.git_sha)"
Write-Host "Completed in $([Math]::Round($elapsed.Elapsed.TotalSeconds)) seconds. Backup: $backupDir"
Write-Host "http://10.200.111.15:8080/staging/qmo?v=$shortSha"
