[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)]
    [string]$ImageTag,

    [string]$ImageNamespace = "raneemalan",

    [ValidateSet("auto", "blue", "green")]
    [string]$Slot = "auto",

    [string]$SiteAddress = ":80",

    [int]$HttpPort = 80,

    [int]$HttpsPort = 443,

    [switch]$StopOldSlot,

    [switch]$AllowMetadataMismatch
)

$ErrorActionPreference = "Stop"

$deployDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$stateFile = Join-Path $deployDir ".active-slot"
$tagFile = Join-Path $deployDir ".last-good-tag"
$composeApp = Join-Path $deployDir "compose.app.yml"
$composeEdge = Join-Path $deployDir "compose.edge.yml"
$caddyFile = Join-Path $deployDir "Caddyfile.active"

function Write-Step([string]$Message) {
    Write-Host ""
    Write-Host "== $Message =="
}

function Assert-LastExit([string]$Action) {
    if ($LASTEXITCODE -ne 0) {
        throw "$Action failed with exit code $LASTEXITCODE"
    }
}

function Get-SlotPort([string]$Name, [string]$Kind) {
    if ($Name -eq "blue") {
        if ($Kind -eq "frontend") { return 18081 }
        return 13001
    }
    if ($Kind -eq "frontend") { return 18082 }
    return 13002
}

function Wait-JsonEndpoint([string]$Url, [int]$TimeoutSeconds = 120) {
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

function Write-Caddyfile([string]$Address, [string]$Upstream) {
    $content = @"
$Address {
	encode zstd gzip

	header {
		X-Content-Type-Options nosniff
		Referrer-Policy strict-origin-when-cross-origin
		Permissions-Policy "camera=(), microphone=(), geolocation=()"
		-Server
	}

	@immutable path /_next/static/* /fonts/*
	header @immutable Cache-Control "public, max-age=31536000, immutable"

	@fresh not path /_next/static/* /fonts/*
	header @fresh Cache-Control "no-store, no-cache, must-revalidate, max-age=0"
	header @fresh Pragma "no-cache"
	header @fresh Expires "0"

	reverse_proxy $Upstream {
		health_uri /api/build-version
		health_interval 15s
		health_timeout 5s
		lb_try_duration 5s
		transport http {
			dial_timeout 2s
			response_header_timeout 30s
		}
	}
}
"@
    Set-Content -Path $caddyFile -Value $content -Encoding utf8
}

Write-Step "Resolve deployment slot"
$currentSlot = ""
if (Test-Path $stateFile) {
    $currentSlot = (Get-Content $stateFile -Raw).Trim()
}

if ($Slot -eq "auto") {
    if ($currentSlot -eq "blue") {
        $targetSlot = "green"
    } elseif ($currentSlot -eq "green") {
        $targetSlot = "blue"
    } else {
        $targetSlot = "blue"
    }
} else {
    $targetSlot = $Slot
}

$oldSlot = if (($currentSlot -eq "blue" -or $currentSlot -eq "green") -and $currentSlot -ne $targetSlot) { $currentSlot } else { "" }
$frontendPort = Get-SlotPort $targetSlot "frontend"
$backendPort = Get-SlotPort $targetSlot "backend"
$projectName = "rased-$targetSlot"
$upstream = "rased-$targetSlot-frontend:3000"

$displayCurrentSlot = if ($currentSlot) { $currentSlot } else { "<none>" }
Write-Host "Current slot: $displayCurrentSlot"
Write-Host "Target slot:  $targetSlot"
Write-Host "Image tag:    $ImageNamespace/rased-*:$ImageTag"

Write-Step "Ensure shared edge network"
docker network inspect rased-edge *> $null
if ($LASTEXITCODE -ne 0) {
    docker network create rased-edge | Out-Host
    Assert-LastExit "docker network create rased-edge"
}

Write-Step "Pull and start $targetSlot stack"
$env:RASED_IMAGE_NAMESPACE = $ImageNamespace
$env:RASED_IMAGE_TAG = $ImageTag
$env:RASED_SLOT = $targetSlot
$env:RASED_FRONTEND_PORT = [string]$frontendPort
$env:RASED_BACKEND_PORT = [string]$backendPort

docker compose --project-name $projectName -f $composeApp pull
Assert-LastExit "docker compose pull $projectName"
docker compose --project-name $projectName -f $composeApp run --rm data-permissions
Assert-LastExit "docker compose run data-permissions $projectName"
docker compose --project-name $projectName -f $composeApp up -d --remove-orphans
Assert-LastExit "docker compose up $projectName"

Write-Step "Verify $targetSlot before switching traffic"
$slotVersion = Wait-JsonEndpoint "http://127.0.0.1:$frontendPort/api/build-version" 180
$slotVersion | ConvertTo-Json -Depth 5 | Write-Host

if (-not $AllowMetadataMismatch -and $slotVersion.image_tag -and $slotVersion.image_tag -ne $ImageTag) {
    throw "Started image reports tag '$($slotVersion.image_tag)', expected '$ImageTag'. Refusing to switch traffic."
}

Write-Step "Switch edge to $targetSlot"
Write-Caddyfile $SiteAddress $upstream
$env:RASED_HTTP_PORT = [string]$HttpPort
$env:RASED_HTTPS_PORT = [string]$HttpsPort

$edgeRunning = $false
docker inspect -f "{{.State.Running}}" rased-edge-caddy *> $null
if ($LASTEXITCODE -eq 0) {
    $edgeRunning = $true
}

if ($edgeRunning) {
    docker exec rased-edge-caddy caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile
    Assert-LastExit "caddy reload"
} else {
    docker compose --project-name rased-edge -f $composeEdge up -d
    Assert-LastExit "docker compose up rased-edge"
}

Write-Step "Verify public edge"
$edgeVersion = Wait-JsonEndpoint "http://127.0.0.1:$HttpPort/api/build-version" 120
$edgeVersion | ConvertTo-Json -Depth 5 | Write-Host

Set-Content -Path $stateFile -Value $targetSlot -Encoding ascii
Set-Content -Path $tagFile -Value $ImageTag -Encoding ascii

if ($StopOldSlot -and $oldSlot) {
    Write-Step "Stop old $oldSlot stack"
    $env:RASED_SLOT = $oldSlot
    $env:RASED_FRONTEND_PORT = [string](Get-SlotPort $oldSlot "frontend")
    $env:RASED_BACKEND_PORT = [string](Get-SlotPort $oldSlot "backend")
    docker compose --project-name "rased-$oldSlot" -f $composeApp down
    Assert-LastExit "docker compose down rased-$oldSlot"
}

Write-Step "Deployment complete"
Write-Host "Active slot: $targetSlot"
Write-Host "Local edge:  http://127.0.0.1:$HttpPort/"
Write-Host "Slot health: http://127.0.0.1:$frontendPort/api/build-version"
