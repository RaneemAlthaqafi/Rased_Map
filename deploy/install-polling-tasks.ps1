[CmdletBinding()]
param(
    [string]$ImageNamespace = "raneemalan",

    [int]$IntervalMinutes = 2,

    [switch]$ProductionOnly,

    [switch]$StagingOnly,

    [switch]$DevelopmentOnly
)

$ErrorActionPreference = "Stop"

$deployDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$pollScript = Join-Path $deployDir "poll-registry-and-deploy.ps1"

if (-not (Test-Path $pollScript)) {
    throw "Missing $pollScript"
}

function Register-RasedTask(
    [string]$TaskName,
    [string]$Channel,
    [string]$Mode
) {
    $args = @(
        "-NoProfile",
        "-ExecutionPolicy", "Bypass",
        "-File", "`"$pollScript`"",
        "-Channel", $Channel,
        "-Mode", $Mode,
        "-ImageNamespace", $ImageNamespace
    ) -join " "

    $action = New-ScheduledTaskAction -Execute "powershell.exe" -Argument $args
    $trigger = New-ScheduledTaskTrigger `
        -Once `
        -At (Get-Date).AddMinutes(1) `
        -RepetitionInterval (New-TimeSpan -Minutes $IntervalMinutes) `
        -RepetitionDuration (New-TimeSpan -Days 3650)
    $settings = New-ScheduledTaskSettingsSet `
        -AllowStartIfOnBatteries `
        -DontStopIfGoingOnBatteries `
        -StartWhenAvailable `
        -MultipleInstances IgnoreNew

    Register-ScheduledTask `
        -TaskName $TaskName `
        -Action $action `
        -Trigger $trigger `
        -Settings $settings `
        -Description "Rased $Mode deployment poller for Docker registry channel '$Channel'." `
        -Force | Out-Host
}

if ($DevelopmentOnly) {
    Register-RasedTask "Rased Deploy Development Poller" "latest" "development"
    Write-Host "Polling tasks installed. Check logs under $deployDir\logs."
    exit 0
}

if (-not $ProductionOnly -and -not $StagingOnly) {
    Register-RasedTask "Rased Deploy Development Poller" "latest" "development"
}

if (-not $ProductionOnly) {
    Register-RasedTask "Rased Deploy Staging Poller" "staging" "staging"
}

if (-not $StagingOnly) {
    Register-RasedTask "Rased Deploy Production Poller" "production" "production"
}

Write-Host "Polling tasks installed. Check logs under $deployDir\logs."
