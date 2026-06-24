param(
    [string]$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path,
    [string]$DropRoot = "D:\rasid-drop",
    [string]$DashboardUrl = "",
    [string]$DiagnoseApiBase = "",
    [switch]$StartLocalStack,
    [switch]$SkipBrowser,
    [switch]$SkipDiagnose,
    [switch]$KeepBrowserOpen
)

$ErrorActionPreference = "Stop"
Set-StrictMode -Version Latest

function Write-Step {
    param([string]$Message)
    Write-Host ""
    Write-Host "==> $Message"
}

function Invoke-LoggedCommand {
    param(
        [string]$LogPath,
        [scriptblock]$Command
    )

    $global:LASTEXITCODE = 0
    $previousErrorActionPreference = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    try {
        & $Command *>&1 |
            ForEach-Object {
                if ($_ -is [System.Management.Automation.ErrorRecord]) {
                    $_.Exception.Message
                }
                else {
                    $_
                }
            } |
            Tee-Object -FilePath $LogPath
    }
    finally {
        $ErrorActionPreference = $previousErrorActionPreference
    }
    if ($LASTEXITCODE -ne 0) {
        throw "Command failed with exit code $LASTEXITCODE. See $LogPath"
    }
}

function Test-HttpOk {
    param([string]$Url)

    try {
        $response = Invoke-WebRequest -Uri $Url -UseBasicParsing -TimeoutSec 10
        return ($response.StatusCode -ge 200 -and $response.StatusCode -lt 300)
    }
    catch {
        return $false
    }
}

function Resolve-BuildVersionUrl {
    param([string]$RequestedUrl)

    $candidates = @()
    if ($RequestedUrl) {
        $candidates += $RequestedUrl
    }
    $candidates += @(
        "http://host.docker.internal:8080/staging/api/build-version",
        "http://host.docker.internal:8080/api/build-version",
        "http://host.docker.internal:18080/api/build-version"
    )

    foreach ($candidate in ($candidates | Select-Object -Unique)) {
        $hostCandidate = $candidate -replace "host\.docker\.internal", "127.0.0.1"
        if (Test-HttpOk $hostCandidate) {
            return $candidate
        }
    }

    return $candidates[0]
}

function Resolve-DiagnoseApiBase {
    param(
        [string]$RequestedBase,
        [switch]$UseLocalStack
    )

    if ($RequestedBase) {
        return $RequestedBase.TrimEnd("/")
    }

    if ($UseLocalStack) {
        return "http://backend:8000"
    }

    $ports = @(3000, 3001, 13000)
    foreach ($port in $ports) {
        $hostBase = "http://127.0.0.1:$port"
        if ((Test-HttpOk "$hostBase/api/health") -and (Test-HttpOk "$hostBase/api/debug/data-quality")) {
            return "http://host.docker.internal:$port"
        }
    }

    return "http://backend:8000"
}

function Write-PlaceholderEnv {
    param([string]$Path)

    if (Test-Path -LiteralPath $Path) {
        Write-Host ".env.rpa already exists; leaving it untouched."
        return
    }

    @"
RPA_DASHBOARD_URL=http://127.0.0.1:8080/staging/admin
RPA_LOGIN_WAIT_SECONDS=300
RPA_DOWNLOAD_WAIT_SECONDS=120
RPA_KEEP_BROWSER_OPEN=1
RPA_WINDOW_WIDTH=1920
RPA_WINDOW_HEIGHT=1080
"@ | Out-File -FilePath $Path -Encoding ascii -NoNewline
}

function Save-WebDriverScreenshot {
    param(
        [string]$Url,
        [string]$OutputPath
    )

    $base = "http://localhost:4444/wd/hub"
    $sessionFile = Join-Path $env:TEMP "rased-stage1a-webdriver-session.json"
    $urlFile = Join-Path $env:TEMP "rased-stage1a-webdriver-url.json"

    '{"capabilities":{"alwaysMatch":{"browserName":"chrome","goog:chromeOptions":{"args":["--window-size=1920,1080"]}}}}' |
        Set-Content -LiteralPath $sessionFile -Encoding ascii -NoNewline
    (@{ url = $Url } | ConvertTo-Json -Compress) |
        Set-Content -LiteralPath $urlFile -Encoding ascii -NoNewline

    $sessionRaw = & curl.exe -s -X POST "$base/session" -H "Content-Type: application/json" --data-binary "@$sessionFile"
    $session = $sessionRaw | ConvertFrom-Json
    $sessionId = $session.value.sessionId
    if (-not $sessionId) {
        throw "Could not create WebDriver session: $sessionRaw"
    }

    try {
        $navigateRaw = & curl.exe -s -X POST "$base/session/$sessionId/url" -H "Content-Type: application/json" --data-binary "@$urlFile"
        $navigate = $navigateRaw | ConvertFrom-Json
        if ($navigate.value -and ($navigate.value.PSObject.Properties.Name -contains "error")) {
            throw "Could not navigate browser: $navigateRaw"
        }

        Start-Sleep -Seconds 2
        $shotRaw = & curl.exe -s -X GET "$base/session/$sessionId/screenshot"
        $shot = $shotRaw | ConvertFrom-Json
        if ($shot.value -and ($shot.value.PSObject.Properties.Name -contains "error")) {
            throw "Could not capture screenshot: $shotRaw"
        }

        [IO.File]::WriteAllBytes($OutputPath, [Convert]::FromBase64String($shot.value))
    }
    finally {
        if ($sessionId) {
            & curl.exe -s -X DELETE "$base/session/$sessionId" | Out-Null
        }
    }
}

$RepoRoot = (Resolve-Path $RepoRoot).Path
$composeFile = Join-Path $RepoRoot "docker-compose.yml"
if (-not (Test-Path -LiteralPath $composeFile)) {
    throw "docker-compose.yml was not found under $RepoRoot"
}

if ($DropRoot -eq "D:\rasid-drop" -and -not (Test-Path -LiteralPath "D:\")) {
    Write-Warning "D: does not exist on this device. Falling back to C:\rasid-drop."
    $DropRoot = "C:\rasid-drop"
}

$dropDrive = Split-Path -Qualifier $DropRoot
if ($dropDrive -and -not (Test-Path -LiteralPath $dropDrive)) {
    throw "The drive for DropRoot does not exist: $dropDrive. Re-run with -DropRoot C:\rasid-drop or another existing path."
}

$folders = @("incoming", "processing", "archive", "rejected", "logs")
foreach ($folder in $folders) {
    New-Item -ItemType Directory -Force -Path (Join-Path $DropRoot $folder) | Out-Null
}

$logsDir = Join-Path $DropRoot "logs"
$stamp = Get-Date -Format "yyyyMMdd-HHmmss"
$composeDropRoot = $DropRoot.Replace("\", "/")
$overrideFile = Join-Path $logsDir "stage1a-compose.override.yml"

@"
services:
  ingestor:
    volumes:
      - "$composeDropRoot/incoming:/app/incoming"
      - "$composeDropRoot/processing:/app/processing"
      - "$composeDropRoot/archive:/app/archive"
      - "$composeDropRoot/rejected:/app/rejected"
      - "$composeDropRoot/logs:/app/logs"
  rpa-browser:
    volumes:
      - "$composeDropRoot/incoming:/home/seluser/Downloads"
  rpa-exporter:
    volumes:
      - "$composeDropRoot/incoming:/app/incoming"
      - "$composeDropRoot/logs:/app/logs"
"@ | Set-Content -LiteralPath $overrideFile -Encoding ascii -NoNewline

$composeArgs = @("-f", $composeFile, "-f", $overrideFile)
$envRpaPath = Join-Path $RepoRoot ".env.rpa"
$samplePath = Join-Path $DropRoot "incoming\stage1a-sample-aligned.csv"

Write-PlaceholderEnv -Path $envRpaPath

@"
DATE,PORT_CODE,GROUP,SOURCE,CFE_UPPER,CFE_LOWER,PROD_BEST_FORECAST
2026-05-18,1001,1,stage1a,100,50,75
"@ | Set-Content -LiteralPath $samplePath -Encoding ascii -NoNewline

Write-Step "Preflight"
Invoke-LoggedCommand -LogPath (Join-Path $logsDir "stage1a-$stamp-step0-docker-version.log") -Command {
    docker version
}
Invoke-LoggedCommand -LogPath (Join-Path $logsDir "stage1a-$stamp-step0-git.log") -Command {
    git -C $RepoRoot status
    git -C $RepoRoot branch --show-current
    git -C $RepoRoot rev-parse --short HEAD
}
Invoke-LoggedCommand -LogPath (Join-Path $logsDir "stage1a-$stamp-step0-services-rpa.log") -Command {
    docker compose @composeArgs --profile rpa config --services
}
Invoke-LoggedCommand -LogPath (Join-Path $logsDir "stage1a-$stamp-step0-services-ingestor.log") -Command {
    docker compose @composeArgs --profile ingestor config --services
}

if ($StartLocalStack) {
    Write-Step "Starting local backend/frontend stack"
    Invoke-LoggedCommand -LogPath (Join-Path $logsDir "stage1a-$stamp-local-stack-up.log") -Command {
        docker compose @composeArgs up -d backend frontend
    }
}

if (-not $SkipBrowser) {
    Write-Step "Starting rpa-browser"
    Invoke-LoggedCommand -LogPath (Join-Path $logsDir "stage1a-$stamp-step3-rpa-browser-up.log") -Command {
        docker pull selenium/standalone-chrome:4.27.0
        docker compose @composeArgs --profile rpa up -d rpa-browser
        docker compose @composeArgs ps rpa-browser
    }

    $noVncLog = Join-Path $logsDir "stage1a-$stamp-step3-novnc.log"
    Invoke-LoggedCommand -LogPath $noVncLog -Command {
        $response = Invoke-WebRequest -Uri "http://localhost:7900" -UseBasicParsing -TimeoutSec 30
        "HTTP $($response.StatusCode) $($response.StatusDescription)"
    }

    $resolvedDashboardUrl = Resolve-BuildVersionUrl -RequestedUrl $DashboardUrl
    $screenshotPath = Join-Path $logsDir "stage1a-step4-buildversion.png"
    Write-Step "Capturing browser proof from $resolvedDashboardUrl"
    Save-WebDriverScreenshot -Url $resolvedDashboardUrl -OutputPath $screenshotPath
    Get-Item -LiteralPath $screenshotPath | Format-List FullName, Length, LastWriteTime

    Start-Process "http://localhost:7900"
}

Write-Step "Running ingestor dry-run"
Invoke-LoggedCommand -LogPath (Join-Path $logsDir "stage1a-$stamp-step6-dryrun.log") -Command {
    docker compose @composeArgs --profile ingestor run --rm --no-deps ingestor python -m rased_ingestor scan --dry-run
}

if (-not $SkipDiagnose) {
    $resolvedApiBase = Resolve-DiagnoseApiBase -RequestedBase $DiagnoseApiBase -UseLocalStack:$StartLocalStack
    Write-Step "Running backend diagnose against $resolvedApiBase"
    Invoke-LoggedCommand -LogPath (Join-Path $logsDir "stage1a-$stamp-step7-diagnose.log") -Command {
        docker compose @composeArgs --profile ingestor run --rm --no-deps -e RASED_API_BASE=$resolvedApiBase ingestor python -m rased_ingestor diagnose
    }
}

Write-Step "Capturing drift evidence"
Invoke-LoggedCommand -LogPath (Join-Path $logsDir "stage1a-$stamp-step8-compose-ps.log") -Command {
    docker compose @composeArgs ps
}
Invoke-LoggedCommand -LogPath (Join-Path $logsDir "stage1a-$stamp-step8-docker-ps.log") -Command {
    docker ps --format "table {{.Names}}\t{{.Image}}\t{{.Status}}\t{{.Ports}}"
}
Invoke-LoggedCommand -LogPath (Join-Path $logsDir "stage1a-$stamp-step8-volume-ls.log") -Command {
    docker volume ls
}

if (-not $SkipBrowser -and -not $KeepBrowserOpen) {
    Write-Step "Stopping rpa-browser only"
    Invoke-LoggedCommand -LogPath (Join-Path $logsDir "stage1a-$stamp-step9-rpa-browser-stop.log") -Command {
        docker compose @composeArgs --profile rpa stop rpa-browser
    }
}

Write-Step "Done"
Write-Host "Evidence folder: $logsDir"
Write-Host "Sample file: $samplePath"
Write-Host "Compose override used for this host: $overrideFile"
