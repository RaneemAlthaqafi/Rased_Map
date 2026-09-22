[CmdletBinding()]
param(
    [Parameter(Mandatory=$true)][string]$StagingTag,
    [Parameter(Mandatory=$true)][string]$ProductionTag,
    [string]$Compose = 'C:\Rased\docker-compose.yml',
    [string]$EnvFile = '',
    [string]$ProjectName = '',
    [string]$Root = 'C:\Rased\automation'
)
$ErrorActionPreference = 'Stop'
$admin = [Security.Principal.WindowsPrincipal]::new([Security.Principal.WindowsIdentity]::GetCurrent())
if (-not $admin.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) { throw 'Open PowerShell as Administrator before deployment' }
function Docker-Checked([string[]]$Arguments) {
    & docker @Arguments
    if ($LASTEXITCODE -ne 0) { throw ('Docker failed: ' + ($Arguments -join ' ')) }
}
if (-not (Test-Path -LiteralPath $Compose)) { throw 'Deployment Compose file not found' }
$composeDir = Split-Path -Parent $Compose
if (-not $EnvFile) {
    foreach ($candidate in @('.env.gateway', '.env')) {
        $path = Join-Path $composeDir $candidate
        if (Test-Path -LiteralPath $path) { $EnvFile = $path; break }
    }
}
if ($EnvFile -and -not (Test-Path -LiteralPath $EnvFile)) { throw ('Environment file not found: ' + $EnvFile) }
# Every Compose call uses the same project/env selection as the running deployment,
# otherwise volumes and ports would silently resolve to defaults.
$composeBase = @('compose')
if ($ProjectName) { $composeBase += @('--project-name', $ProjectName) }
if ($EnvFile) { $composeBase += @('--env-file', $EnvFile) }
function Compose-Args([string[]]$Overrides, [string[]]$Arguments) {
    $list = $composeBase + @('-f', $Compose)
    foreach ($file in $Overrides) { $list += @('-f', $file) }
    return $list + $Arguments
}
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$backup = Join-Path $composeDir ('backups\sync-' + $stamp)
New-Item -ItemType Directory -Path $backup -Force | Out-Null
Copy-Item -LiteralPath $Compose -Destination (Join-Path $backup 'docker-compose.yml')
if ($EnvFile) { Copy-Item -LiteralPath $EnvFile -Destination (Join-Path $backup (Split-Path -Leaf $EnvFile)) }
# The backup may contain provisioning secrets: retain only administrator/current-user access.
$identity = [Security.Principal.WindowsIdentity]::GetCurrent()
$acl = [Security.AccessControl.DirectorySecurity]::new()
$acl.SetAccessRuleProtection($true, $false)
foreach ($sid in @($identity.User, [Security.Principal.SecurityIdentifier]::new('S-1-5-18'), [Security.Principal.SecurityIdentifier]::new('S-1-5-32-544'))) {
    $acl.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new($sid, 'FullControl', 'ContainerInherit,ObjectInherit', 'None', 'Allow'))
}
Set-Acl -LiteralPath $backup -AclObject $acl
$services = @(& docker @(Compose-Args @() @('config', '--services')))
if ($LASTEXITCODE -ne 0) { throw 'Cannot read Compose configuration' }
foreach ($required in @('staging-backend','staging-frontend','production-backend','production-frontend','edge')) {
    if ($required -notin $services) { throw ('Expected deployment service missing: ' + $required + '. Do not run against the development Compose file.') }
}
$pollers = @(Get-ScheduledTask -ErrorAction SilentlyContinue | Where-Object { $_.TaskName -like 'Rased Deploy*' -and $_.State -ne 'Disabled' })
if ($pollers.Count) { throw ('Disable registry polling tasks first, otherwise they can replace pinned images: ' + (($pollers | ForEach-Object TaskName) -join ', ')) }
$task = Get-ScheduledTask -TaskName 'Rased-Data-Sync' -ErrorAction SilentlyContinue
$edgeId = (& docker @(Compose-Args @() @('ps', '-q', 'edge'))).Trim()
if (-not $edgeId) { throw 'Edge container not found' }
$edgeBefore = @((& docker inspect $edgeId | ConvertFrom-Json))[0]
if (@($edgeBefore.Mounts | Where-Object { $_.Destination -eq '/etc/caddy/Caddyfile' }).Count) {
    throw 'Edge uses a mounted Caddyfile. Review and back up that configuration, then apply the two ingestion routes before using this image-based updater. No services have been stopped.'
}
@{ image = $edgeBefore.Config.Image; imageId = $edgeBefore.Image } | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $backup 'edge-before.json')
# Write and validate every override before stopping anything. The edge proxies
# /api/ingestion* straight to the backends, so each backend must join the edge
# network under the name the Caddyfile expects.
$overrideFiles = @{}
foreach ($environment in @('staging','production')) {
    $tag = if ($environment -eq 'staging') { $StagingTag } else { $ProductionTag }
    $frontTag = if ($environment -eq 'staging' -and $tag -like 'sha-*') { $tag + '-staging' } else { $tag }
    $overrides = @{ services = @{} }
    $overrides.services[$environment + '-backend'] = @{
        image = 'raneemalan/rased-backend:' + $tag
        networks = @{ edge = @{ aliases = @('rased-' + $environment + '-backend') } }
    }
    $overrides.services[$environment + '-frontend'] = @{ image = 'raneemalan/rased-frontend:' + $frontTag }
    $override = Join-Path $composeDir ('compose.sync-' + $environment + '.json')
    $overrides | ConvertTo-Json -Depth 6 | Set-Content -LiteralPath $override -Encoding UTF8
    Docker-Checked (Compose-Args @($override) @('config', '--quiet'))
    $overrideFiles[$environment] = $override
}
$edgeOverride = Join-Path $composeDir 'compose.sync-edge.json'
@{ services = @{ edge = @{ image = 'raneemalan/rased-edge:' + $ProductionTag } } } | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath $edgeOverride -Encoding UTF8
Docker-Checked (Compose-Args @($edgeOverride) @('config', '--quiet'))
if ($task) { Disable-ScheduledTask -TaskName 'Rased-Data-Sync' | Out-Null; Stop-ScheduledTask -TaskName 'Rased-Data-Sync' }
foreach ($environment in @('staging','production')) {
    $tag = if ($environment -eq 'staging') { $StagingTag } else { $ProductionTag }
    $frontTag = if ($environment -eq 'staging' -and $tag -like 'sha-*') { $tag + '-staging' } else { $tag }
    $backendImage = 'raneemalan/rased-backend:' + $tag
    $frontendImage = 'raneemalan/rased-frontend:' + $frontTag
    Docker-Checked @('pull', $backendImage)
    Docker-Checked @('pull', $frontendImage)
    $containerId = (& docker @(Compose-Args @() @('ps', '-q', ($environment + '-backend')))).Trim()
    if (-not $containerId) { throw 'Expected running backend container not found' }
    $container = @((& docker inspect $containerId | ConvertFrom-Json))[0]
    $mount = @($container.Mounts | Where-Object { $_.Destination -eq '/app/data' })
    if ($mount.Count -ne 1 -or $mount[0].Type -ne 'volume') { throw 'Expected one named /app/data volume; review deployment before proceeding' }
    $frontId = (& docker @(Compose-Args @() @('ps', '-q', ($environment + '-frontend')))).Trim()
    if (-not $frontId) { throw 'Expected running frontend container not found' }
    $frontBefore = @((& docker inspect $frontId | ConvertFrom-Json))[0]
    $before = @{ backend = $container.Config.Image; backendId = $container.Image; frontend = $frontBefore.Config.Image; frontendId = $frontBefore.Image; volume = $mount[0].Name }
    $before | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $backup ($environment + '-before.json'))
    Docker-Checked (Compose-Args @() @('stop', ($environment + '-backend')))
    try {
        Docker-Checked @('run','--rm','--user','0:0','--entrypoint','python','--mount',('source=' + $mount[0].Name + ',target=/source,readonly'),'--mount',('type=bind,source=' + $backup + ',target=/backup'),$backendImage,'/app/automation/backup_volume.py',('/backup/' + $environment + '.zip'))
    } catch {
        Docker-Checked (Compose-Args @() @('start', ($environment + '-backend')))
        throw
    }
    Docker-Checked (Compose-Args @($overrideFiles[$environment]) @('up','-d','--no-deps','--force-recreate',($environment + '-backend'),($environment + '-frontend')))
    $url = if ($environment -eq 'staging') { 'http://localhost:8080/staging/api/health' } else { 'http://localhost:8080/api/health' }
    $ready = $false
    for ($i=0; $i -lt 120; $i++) {
        try { $health = Invoke-RestMethod $url -TimeoutSec 10; if ($health.scheduled_ingestion -eq 'rased-scheduled-ingestion-v1') { $ready=$true; break } } catch { }
        Start-Sleep -Seconds 5
    }
    if (-not $ready) { throw ('Health check failed; task remains disabled. Backup: ' + $backup) }
}
Docker-Checked @('pull', ('raneemalan/rased-edge:' + $ProductionTag))
Docker-Checked (Compose-Args @($edgeOverride) @('up','-d','--no-deps','--force-recreate','edge'))
# The ingestion route must reach each backend through the edge: 401 proves routing, 502 means DNS/network failure.
foreach ($probe in @('http://localhost:8080/api/ingestion/status', 'http://localhost:8080/staging/api/ingestion/status')) {
    $code = 0
    for ($i=0; $i -lt 24 -and $code -ne 401; $i++) {
        try { Invoke-WebRequest $probe -UseBasicParsing -TimeoutSec 10 | Out-Null; $code = 200 }
        catch { if ($_.Exception.Response) { $code = [int]$_.Exception.Response.StatusCode } }
        if ($code -ne 401) { Start-Sleep -Seconds 5 }
    }
    if ($code -ne 401) { throw ('Edge cannot reach the ingestion API at ' + $probe + ' (HTTP ' + $code + '). Task remains disabled. Backup: ' + $backup) }
}
& (Join-Path $PSScriptRoot 'Install-RasedSync.ps1') -Root $Root
Write-Output ('Backup: ' + $backup + '. Future Compose updates must include the compose.sync-*.json overrides or use the same pinned images.')
