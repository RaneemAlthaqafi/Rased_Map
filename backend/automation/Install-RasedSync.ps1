[CmdletBinding()]
param(
    [string]$Root = 'C:\Rased\automation',
    [string]$Source = "\\prdfls\Data and analytics\DnA-AA\AA-project-Master Works\1-Sprint one deliverables\03 - UC's Operations\Use Case 1 - RASED\Input_Backup"
)
$ErrorActionPreference = 'Stop'
$identity = [Security.Principal.WindowsIdentity]::GetCurrent()
$principal = [Security.Principal.WindowsPrincipal]::new($identity)
if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) { throw 'Run PowerShell as Administrator under the account that can access the shared folder' }
if (-not (Test-Path -LiteralPath $Source -PathType Container)) { throw 'Shared folder is not accessible by this Windows account' }
New-Item -ItemType Directory -Path $Root -Force | Out-Null
$acl = [Security.AccessControl.DirectorySecurity]::new()
$acl.SetAccessRuleProtection($true, $false)
foreach ($sid in @($identity.User, [Security.Principal.SecurityIdentifier]::new('S-1-5-18'), [Security.Principal.SecurityIdentifier]::new('S-1-5-32-544'))) {
    $acl.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new($sid, 'FullControl', 'ContainerInherit,ObjectInherit', 'None', 'Allow'))
}
Set-Acl -LiteralPath $Root -AclObject $acl
$runner = Join-Path $Root 'Invoke-RasedSync.ps1'
if ([IO.Path]::GetFullPath($runner) -ne [IO.Path]::GetFullPath((Join-Path $PSScriptRoot 'Invoke-RasedSync.ps1'))) { Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'Invoke-RasedSync.ps1') -Destination $runner -Force }
$config = @{ source = $Source; environments = @(
    @{ name = 'staging'; url = 'http://localhost:8080/staging'; credential = 'staging.credential.xml' },
    @{ name = 'production'; url = 'http://localhost:8080'; credential = 'production.credential.xml' }
); datasets = @(
    @{ kind = 'actuals'; pattern = 'table_PORT_VOLUME_DAILY_V2_updated*'; frequency = 'daily' },
    @{ kind = 'hourly_actuals'; pattern = 'table_PORT_VOLUME_HOURLY_V2*'; frequency = 'daily' },
    @{ kind = 'aligned'; pattern = 'FORECASTING_RASID_All_Predictions*'; frequency = 'weekly' },
    @{ kind = 'forecast'; pattern = 'final_hourly_forecast_ALIGNED*'; frequency = 'weekly' },
    @{ kind = 'anomaly'; pattern = 'rasid_anomaly_actions*'; frequency = 'weekly' },
    @{ kind = 'events'; pattern = 'events_AR_En_updated_rasid_updated*'; frequency = 'monthly' }
) }
$configPath = Join-Path $Root 'config.json'
if (Test-Path -LiteralPath $configPath) { Copy-Item -LiteralPath $configPath -Destination ($configPath + '.bak-' + (Get-Date -Format 'yyyyMMddHHmmss')) }
$config | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath $configPath -Encoding UTF8
foreach ($environment in $config.environments) {
    $credential = Get-Credential -Message ('Rased administrator account for ' + $environment.name)
    if (-not $credential) { throw 'Setup cancelled' }
    $credential | Export-Clixml -LiteralPath (Join-Path $Root $environment.credential)
}
$powerShell = "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe"
& $powerShell -NoProfile -NonInteractive -File $runner -Root $Root -CheckOnly
if ($LASTEXITCODE -ne 0) { throw 'Backend preflight failed. Task was not registered; inspect logs.' }
$windows = Get-Credential -UserName $identity.Name -Message 'Windows password for unattended access to the shared folder (not your PIN)'
if (-not $windows -or $windows.UserName -ne $identity.Name) { throw 'Use the same Windows account that installed and encrypted the credentials' }
$start = (Get-Date).Date.AddHours(10)
if ($start -lt (Get-Date)) { $start = $start.AddDays(1) }
if ((Get-TimeZone).Id -ne 'Arab Standard Time') { throw 'Set the deployment device timezone to Riyadh before registering this task' }
$action = New-ScheduledTaskAction -Execute $powerShell -Argument ('-NoProfile -NonInteractive -WindowStyle Hidden -File "' + $runner + '" -Root "' + $Root + '"')
$trigger = New-ScheduledTaskTrigger -Once -At $start -RepetitionInterval (New-TimeSpan -Minutes 15)
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Hours 6) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
Register-ScheduledTask -TaskName 'Rased-Data-Sync' -Action $action -Trigger $trigger -Settings $settings -User $identity.Name -Password $windows.GetNetworkCredential().Password -RunLevel Limited -Force | Out-Null
$windows = $null
Write-Output 'Installed Rased-Data-Sync. Daily: 10:00; weekly: Tuesday 10:00; monthly: day 1 10:00 Riyadh. Retry/check every 15 minutes. Logs and protected credentials are in the automation directory.'
