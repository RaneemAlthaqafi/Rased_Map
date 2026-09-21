[CmdletBinding()]
param(
    [Parameter(Mandatory=$true)][string]$StagingTag,
    [Parameter(Mandatory=$true)][string]$ProductionTag,
    [string]$Compose = 'C:\Rased\docker-compose.yml',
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
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$backup = Join-Path (Split-Path -Parent $Compose) ('backups\sync-' + $stamp)
New-Item -ItemType Directory -Path $backup -Force | Out-Null
Copy-Item -LiteralPath $Compose -Destination (Join-Path $backup 'docker-compose.yml')
$envFile = Join-Path (Split-Path -Parent $Compose) '.env'
if (Test-Path -LiteralPath $envFile) { Copy-Item -LiteralPath $envFile -Destination (Join-Path $backup '.env') }
# The backup may contain provisioning secrets: retain only administrator/current-user access.
$identity = [Security.Principal.WindowsIdentity]::GetCurrent()
$acl = [Security.AccessControl.DirectorySecurity]::new()
$acl.SetAccessRuleProtection($true, $false)
foreach ($sid in @($identity.User, [Security.Principal.SecurityIdentifier]::new('S-1-5-18'), [Security.Principal.SecurityIdentifier]::new('S-1-5-32-544'))) {
    $acl.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new($sid, 'FullControl', 'ContainerInherit,ObjectInherit', 'None', 'Allow'))
}
Set-Acl -LiteralPath $backup -AclObject $acl
$services = @(& docker compose -f $Compose config --services)
if ($LASTEXITCODE -ne 0) { throw 'Cannot read Compose configuration' }
foreach ($required in @('staging-backend','staging-frontend','production-backend','production-frontend','edge')) {
    if ($required -notin $services) { throw ('Expected deployment service missing: ' + $required + '. Do not run against the development Compose file.') }
}
$task = Get-ScheduledTask -TaskName 'Rased-Data-Sync' -ErrorAction SilentlyContinue
$edgeId = (& docker compose -f $Compose ps -q edge).Trim()
if (-not $edgeId) { throw 'Edge container not found' }
$edgeBefore = @((& docker inspect $edgeId | ConvertFrom-Json))[0]
if (@($edgeBefore.Mounts | Where-Object { $_.Destination -eq '/etc/caddy/Caddyfile' }).Count) {
    throw 'Edge uses a mounted Caddyfile. Review and back up that configuration, then apply the two ingestion routes before using this image-based updater. No services have been stopped.'
}
@{ image = $edgeBefore.Config.Image; imageId = $edgeBefore.Image } | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $backup 'edge-before.json')
if ($task) { Disable-ScheduledTask -TaskName 'Rased-Data-Sync' | Out-Null; Stop-ScheduledTask -TaskName 'Rased-Data-Sync' }
foreach ($environment in @('staging','production')) {
    $tag = if ($environment -eq 'staging') { $StagingTag } else { $ProductionTag }
    $frontTag = if ($environment -eq 'staging' -and $tag -like 'sha-*') { $tag + '-staging' } else { $tag }
    $backendImage = 'raneemalan/rased-backend:' + $tag
    $frontendImage = 'raneemalan/rased-frontend:' + $frontTag
    Docker-Checked @('pull', $backendImage)
    Docker-Checked @('pull', $frontendImage)
    $containerId = (& docker compose -f $Compose ps -q ($environment + '-backend')).Trim()
    if (-not $containerId) { throw 'Expected running backend container not found' }
    $container = @((& docker inspect $containerId | ConvertFrom-Json))[0]
    $mount = @($container.Mounts | Where-Object { $_.Destination -eq '/app/data' })
    if ($mount.Count -ne 1 -or $mount[0].Type -ne 'volume') { throw 'Expected one named /app/data volume; review deployment before proceeding' }
    $frontId = (& docker compose -f $Compose ps -q ($environment + '-frontend')).Trim()
    if (-not $frontId) { throw 'Expected running frontend container not found' }
    $frontBefore = @((& docker inspect $frontId | ConvertFrom-Json))[0]
    $before = @{ backend = $container.Config.Image; backendId = $container.Image; frontend = $frontBefore.Config.Image; frontendId = $frontBefore.Image; volume = $mount[0].Name }
    $before | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $backup ($environment + '-before.json'))
    Docker-Checked @('compose','-f',$Compose,'stop',($environment + '-backend'))
    try {
        Docker-Checked @('run','--rm','--user','0:0','--entrypoint','python','--mount',('source=' + $mount[0].Name + ',target=/source,readonly'),'--mount',('type=bind,source=' + $backup + ',target=/backup'),$backendImage,'/app/automation/backup_volume.py',('/backup/' + $environment + '.zip'))
    } catch {
        Docker-Checked @('compose','-f',$Compose,'start',($environment + '-backend'))
        throw
    }
    $overrides = @{ services = @{} }
    $overrides.services[$environment + '-backend'] = @{ image = $backendImage }
    $overrides.services[$environment + '-frontend'] = @{ image = $frontendImage }
    $override = Join-Path (Split-Path -Parent $Compose) ('compose.sync-' + $environment + '.json')
    $overrides | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath $override -Encoding UTF8
    Docker-Checked @('compose','-f',$Compose,'-f',$override,'up','-d','--no-deps','--force-recreate',($environment + '-backend'),($environment + '-frontend'))
    $url = if ($environment -eq 'staging') { 'http://localhost:8080/staging/api/health' } else { 'http://localhost:8080/api/health' }
    $ready = $false
    for ($i=0; $i -lt 120; $i++) {
        try { $health = Invoke-RestMethod $url -TimeoutSec 10; if ($health.scheduled_ingestion -eq 'rased-scheduled-ingestion-v1') { $ready=$true; break } } catch { }
        Start-Sleep -Seconds 5
    }
    if (-not $ready) { throw ('Health check failed; task remains disabled. Backup: ' + $backup) }
}
$edge = 'raneemalan/rased-edge:' + $ProductionTag
Docker-Checked @('pull',$edge)
$edgeOverride = Join-Path (Split-Path -Parent $Compose) 'compose.sync-edge.json'
@{ services = @{ edge = @{ image = $edge } } } | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath $edgeOverride -Encoding UTF8
Docker-Checked @('compose','-f',$Compose,'-f',$edgeOverride,'up','-d','--no-deps','--force-recreate','edge')
& (Join-Path $PSScriptRoot 'Install-RasedSync.ps1') -Root $Root
Write-Output ('Backup: ' + $backup + '. Future Compose updates must include the compose.sync-*.json overrides or use the same pinned images.')
