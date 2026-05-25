[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)]
    [ValidateSet("blue", "green")]
    [string]$Slot,

    [string]$SiteAddress = ":80",

    [int]$HttpPort = 80
)

$ErrorActionPreference = "Stop"

$deployDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$stateFile = Join-Path $deployDir ".active-slot"
$caddyFile = Join-Path $deployDir "Caddyfile.active"
$frontendPort = if ($Slot -eq "blue") { 18081 } else { 18082 }
$upstream = "rased-$Slot-frontend:3000"

function Wait-JsonEndpoint([string]$Url, [int]$TimeoutSeconds = 60) {
    $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
    while ((Get-Date) -lt $deadline) {
        try {
            $response = Invoke-WebRequest $Url -UseBasicParsing -TimeoutSec 10
            if ($response.StatusCode -ge 200 -and $response.StatusCode -lt 300) {
                return $response.Content | ConvertFrom-Json
            }
        } catch {
            Start-Sleep -Seconds 2
        }
    }
    throw "Timed out waiting for $Url"
}

function Write-Caddyfile([string]$Address, [string]$Target) {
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

	reverse_proxy $Target {
		health_uri /api/build-version
		health_interval 15s
		health_timeout 5s
		lb_try_duration 5s
	}
}
"@
    Set-Content -Path $caddyFile -Value $content -Encoding utf8
}

Write-Host "Checking $Slot slot..."
$slotVersion = Wait-JsonEndpoint "http://127.0.0.1:$frontendPort/api/build-version"
$slotVersion | ConvertTo-Json -Depth 5 | Write-Host

Write-Caddyfile $SiteAddress $upstream
docker exec rased-edge-caddy caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile
if ($LASTEXITCODE -ne 0) {
    throw "Caddy reload failed with exit code $LASTEXITCODE"
}

$edgeVersion = Wait-JsonEndpoint "http://127.0.0.1:$HttpPort/api/build-version"
$edgeVersion | ConvertTo-Json -Depth 5 | Write-Host
Set-Content -Path $stateFile -Value $Slot -Encoding ascii
Write-Host "Active slot is now $Slot"
