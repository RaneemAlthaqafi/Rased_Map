param(
    [string]$ComposeFile = "C:\Rased\docker-compose.yml",
    [string]$DropRoot = "C:\rasid-stage1a-drop",
    [string]$StagingBaseUrl = "http://127.0.0.1:8080/staging",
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
                } else {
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
        $response = Invoke-WebRequest -Uri $Url -UseBasicParsing -TimeoutSec 15
        return ($response.StatusCode -ge 200 -and $response.StatusCode -lt 300)
    }
    catch {
        return $false
    }
}

function Wait-HttpOk {
    param(
        [string]$Url,
        [int]$TimeoutSeconds = 90
    )

    $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
    while ((Get-Date) -lt $deadline) {
        if (Test-HttpOk -Url $Url) {
            return
        }
        Start-Sleep -Seconds 2
    }
    throw "Timed out waiting for $Url"
}

if (-not (Test-Path -LiteralPath $ComposeFile)) {
    throw "Compose file not found: $ComposeFile"
}

$DropRoot = $DropRoot.TrimEnd("\")
$dropDrive = Split-Path -Qualifier $DropRoot
if ($dropDrive -and -not (Test-Path -LiteralPath $dropDrive)) {
    throw "Drive does not exist for DropRoot: $dropDrive"
}

$folders = @("incoming", "processing", "archive", "rejected", "logs")
foreach ($folder in $folders) {
    New-Item -ItemType Directory -Force -Path (Join-Path $DropRoot $folder) | Out-Null
}

$logsDir = Join-Path $DropRoot "logs"
$stamp = Get-Date -Format "yyyyMMdd-HHmmss"
$stagingBase = $StagingBaseUrl.TrimEnd("/")
$containerStagingBase = $stagingBase -replace "^http://127\.0\.0\.1", "http://host.docker.internal"
$containerStagingBase = $containerStagingBase -replace "^http://localhost", "http://host.docker.internal"
$buildVersionUrl = "$stagingBase/api/build-version"
$containerBuildVersionUrl = "$containerStagingBase/api/build-version"
$browserName = "rasid-stage1a-browser"

Write-Step "Preflight: Docker, current stack, and staging URL"
Invoke-LoggedCommand -LogPath (Join-Path $logsDir "stage1a-$stamp-step0-docker.log") -Command {
    docker version
    docker compose -f $ComposeFile config --services
    docker compose -f $ComposeFile ps
}

if (-not (Test-HttpOk -Url $buildVersionUrl)) {
    throw "Staging build-version is not reachable: $buildVersionUrl"
}

Invoke-LoggedCommand -LogPath (Join-Path $logsDir "stage1a-$stamp-step0-build-version.log") -Command {
    Invoke-WebRequest -Uri $buildVersionUrl -UseBasicParsing | Select-Object StatusCode,Content
}

Write-Step "Creating isolated Stage 1A sample file"
$samplePath = Join-Path $DropRoot "incoming\stage1a-sample-aligned.csv"
@"
DATE,PORT_CODE,GROUP,SOURCE,CFE_UPPER,CFE_LOWER,PROD_BEST_FORECAST
2026-05-18,31,3,stage1a,100,50,75
"@ | Set-Content -LiteralPath $samplePath -Encoding ascii -NoNewline

Write-Step "Pulling required local-agent Docker images"
Invoke-LoggedCommand -LogPath (Join-Path $logsDir "stage1a-$stamp-step1-pull-images.log") -Command {
    docker pull selenium/standalone-chrome:4.27.0
    docker pull raneemalan/rased-rpa-exporter:latest
    docker pull raneemalan/rased-ingestor:latest
}

Write-Step "Starting standalone RPA browser container"
$existingBrowser = docker ps -a --filter "name=^/$browserName$" --format "{{.Names}}"
if ($existingBrowser -eq $browserName) {
    docker rm -f $browserName | Out-Null
}

$incomingHost = (Join-Path $DropRoot "incoming").Replace("\", "/")
$logsHost = (Join-Path $DropRoot "logs").Replace("\", "/")
$processingHost = (Join-Path $DropRoot "processing").Replace("\", "/")
$archiveHost = (Join-Path $DropRoot "archive").Replace("\", "/")
$rejectedHost = (Join-Path $DropRoot "rejected").Replace("\", "/")

Invoke-LoggedCommand -LogPath (Join-Path $logsDir "stage1a-$stamp-step2-rpa-browser.log") -Command {
    docker run -d `
        --name $browserName `
        --shm-size=2g `
        -p 4444:4444 `
        -p 7900:7900 `
        -e SE_NODE_SESSION_TIMEOUT=3600 `
        -v "${incomingHost}:/home/seluser/Downloads" `
        selenium/standalone-chrome:4.27.0
    docker ps --filter "name=^/$browserName$" --format "table {{.Names}}\t{{.Image}}\t{{.Status}}\t{{.Ports}}"
}

Wait-HttpOk -Url "http://127.0.0.1:4444/status" -TimeoutSeconds 120
Wait-HttpOk -Url "http://127.0.0.1:7900" -TimeoutSeconds 120

Write-Step "Running rpa-exporter against staging build-version"
$rpaEnvPath = Join-Path $logsDir "stage1a-rpa.env"
$screenshotInContainer = "/app/logs/stage1a-rpa-buildversion.png"
$rpaJobsJson = @(
    '[{"name":"build-version",',
    '"url":"', $containerBuildVersionUrl, '",',
    '"login_wait":false,',
    '"download_wait_seconds":1,',
    '"steps":[{"action":"sleep","seconds":2},{"action":"screenshot","path":"', $screenshotInContainer, '"}]}]'
) -join ""

@"
RPA_JOBS_JSON=$rpaJobsJson
RPA_LOGIN_WAIT_SECONDS=0
RPA_DOWNLOAD_WAIT_SECONDS=1
RPA_KEEP_BROWSER_OPEN=1
RPA_WINDOW_WIDTH=1920
RPA_WINDOW_HEIGHT=1080
"@ | Set-Content -LiteralPath $rpaEnvPath -Encoding ascii -NoNewline

Invoke-LoggedCommand -LogPath (Join-Path $logsDir "stage1a-$stamp-step3-rpa-exporter.log") -Command {
    docker run --rm `
        --name rasid-stage1a-exporter `
        --env-file $rpaEnvPath `
        -e RPA_WEBDRIVER_URL=http://host.docker.internal:4444/wd/hub `
        -e RPA_INCOMING_DIR=/app/incoming `
        -v "${incomingHost}:/app/incoming" `
        -v "${logsHost}:/app/logs" `
        raneemalan/rased-rpa-exporter:latest
}

$screenshotPath = Join-Path $logsDir "stage1a-rpa-buildversion.png"
if (-not (Test-Path -LiteralPath $screenshotPath)) {
    throw "RPA screenshot was not created: $screenshotPath"
}

Write-Step "Running ingestor dry-run in an isolated Docker container"
Invoke-LoggedCommand -LogPath (Join-Path $logsDir "stage1a-$stamp-step4-ingestor-dry-run.log") -Command {
    docker run --rm `
        --name rasid-stage1a-ingestor-dryrun `
        -e RASED_API_BASE=$containerStagingBase `
        -e RASED_REQUEST_TIMEOUT_SECONDS=300 `
        -v "${incomingHost}:/app/incoming" `
        -v "${processingHost}:/app/processing" `
        -v "${archiveHost}:/app/archive" `
        -v "${rejectedHost}:/app/rejected" `
        -v "${logsHost}:/app/logs" `
        raneemalan/rased-ingestor:latest `
        python -m rased_ingestor scan --dry-run
}

Write-Step "Running backend health diagnose from Docker"
Invoke-LoggedCommand -LogPath (Join-Path $logsDir "stage1a-$stamp-step5-ingestor-diagnose.log") -Command {
    docker run --rm `
        --name rasid-stage1a-ingestor-diagnose `
        -e RASED_API_BASE=$containerStagingBase `
        -e RASED_REQUEST_TIMEOUT_SECONDS=300 `
        -v "${incomingHost}:/app/incoming" `
        -v "${processingHost}:/app/processing" `
        -v "${archiveHost}:/app/archive" `
        -v "${rejectedHost}:/app/rejected" `
        -v "${logsHost}:/app/logs" `
        raneemalan/rased-ingestor:latest `
        python -m rased_ingestor diagnose
}

Write-Step "Capturing post-test Docker evidence"
Invoke-LoggedCommand -LogPath (Join-Path $logsDir "stage1a-$stamp-step6-post-docker.log") -Command {
    docker compose -f $ComposeFile ps
    docker ps --format "table {{.Names}}\t{{.Image}}\t{{.Status}}\t{{.Ports}}"
    docker volume ls
}

if (-not $KeepBrowserOpen) {
    Write-Step "Stopping only the standalone Stage 1A browser container"
    Invoke-LoggedCommand -LogPath (Join-Path $logsDir "stage1a-$stamp-step7-stop-browser.log") -Command {
        docker rm -f $browserName
    }
} else {
    Write-Host ""
    Write-Host "RPA browser left open. View it at http://localhost:7900"
}

Write-Step "Done"
Write-Host "Evidence folder: $logsDir"
Write-Host "Screenshot: $screenshotPath"
Write-Host "Sample file: $samplePath"
Write-Host "No production service was recreated by this script."
