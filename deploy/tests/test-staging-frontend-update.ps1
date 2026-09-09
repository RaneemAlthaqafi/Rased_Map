$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$updater = Join-Path $repo 'frontend\public\operations\update-staging-frontend.ps1'
$fixtureRoot = Join-Path ([IO.Path]::GetTempPath()) ('qmo-updater-test-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $fixtureRoot | Out-Null
$global:qmoUpdateTestCalls = New-Object 'System.Collections.Generic.List[string]'
$global:qmoUpdateTestFailPull = $false
$global:qmoUpdateTestRequests = 0
$commit = '123456789abc'

function docker {
    $global:qmoUpdateTestCalls.Add(($args -join ' '))
    $global:LASTEXITCODE = 0
    if ($args[0] -eq 'inspect') {
        return '{"Image":"sha256:previous","Config":{"Labels":{"com.docker.compose.service":"staging-frontend","com.docker.compose.project":"existing-rased"}}}'
    }
    if ($args -contains '--services') { return @('staging-frontend', 'production-frontend') }
    if ($args[0] -eq 'pull' -and $global:qmoUpdateTestFailPull) { $global:LASTEXITCODE = 1 }
}
function Invoke-RestMethod {
    param($Uri, $TimeoutSec)
    if ($Uri -notmatch '/staging/api/build-version') { throw 'Unexpected endpoint' }
    $global:qmoUpdateTestRequests++
    if ($global:qmoUpdateTestRequests -eq 1) { return @{ git_sha = 'older-build' } }
    return @{ git_sha = '123456789abcdef0123456789abcdef0123456789a' }
}
function Start-Sleep { param($Seconds) }

try {
    $successDir = Join-Path $fixtureRoot 'success'
    New-Item -ItemType Directory -Path $successDir | Out-Null
    $compose = Join-Path $successDir 'docker-compose.yml'
    'services: {}' | Set-Content -LiteralPath $compose -Encoding ASCII
    $before = Get-Content -LiteralPath $compose -Raw
    & $updater -Commit $commit -DeploymentDirectory $successDir
    $override = Get-Content -LiteralPath (Join-Path $successDir 'staging-frontend-image.json') -Raw | ConvertFrom-Json
    if ($override.services.'staging-frontend'.image -ne "raneemalan/rased-frontend:sha-$commit-staging") { throw 'Wrong pinned image' }
    if (($override.services.PSObject.Properties.Name | Measure-Object).Count -ne 1) { throw 'Other services overridden' }
    if ((Get-Content -LiteralPath $compose -Raw) -ne $before) { throw 'Original Compose modified' }
    $upCalls = @($global:qmoUpdateTestCalls | Where-Object { $_ -match ' up ' })
    if ($upCalls.Count -ne 1 -or $upCalls[0] -notmatch 'up -d --no-deps --pull never staging-frontend$') { throw 'Unexpected service update' }
    if ($upCalls[0] -notmatch '--project-name existing-rased') { throw 'Existing project not reused' }
    if ($global:qmoUpdateTestRequests -ne 2) { throw 'Old deployed SHA was not rejected' }
    Write-Host 'PASS: exact image, existing project, frontend only, config backup, SHA readiness polling'

    $global:qmoUpdateTestCalls.Clear()
    $global:qmoUpdateTestFailPull = $true
    $failedDir = Join-Path $fixtureRoot 'failed'
    New-Item -ItemType Directory -Path $failedDir | Out-Null
    'services: {}' | Set-Content -LiteralPath (Join-Path $failedDir 'docker-compose.yml') -Encoding ASCII
    $failed = $false
    try { & $updater -Commit $commit -DeploymentDirectory $failedDir } catch { $failed = $true }
    if (-not $failed) { throw 'Failed download did not stop deployment' }
    if ($global:qmoUpdateTestCalls | Where-Object { $_ -match ' up |^tag ' }) { throw 'Deployment continued after failed download' }
    if (Test-Path -LiteralPath (Join-Path $failedDir 'staging-frontend-image.json')) { throw 'Configuration changed after failed download' }
    Write-Host 'PASS: failed image download stops before deployment or config changes'
} finally {
    Remove-Variable -Name qmoUpdateTestCalls,qmoUpdateTestFailPull,qmoUpdateTestRequests -Scope Global
    $resolved = [IO.Path]::GetFullPath($fixtureRoot)
    $tempRoot = [IO.Path]::GetFullPath([IO.Path]::GetTempPath())
    if ($resolved.StartsWith($tempRoot, [StringComparison]::OrdinalIgnoreCase)) {
        Remove-Item -LiteralPath $resolved -Recurse -Force
    }
}
