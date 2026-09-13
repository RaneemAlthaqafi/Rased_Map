[CmdletBinding()]
param(
    [int]$PortCd = 83,
    [string]$WeekStart = "",
    [string]$ApiBase = "http://host.docker.internal:8080",
    [string]$DashboardUrl = "http://10.200.111.15:8080/rased",
    [string]$OutputDirectory = "C:\Rased\exports\weekly-newsletters",
    [string]$Image = "rased-newsletter-export:local"
)
$ErrorActionPreference = "Stop"

if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
    throw "Docker Desktop is required."
}
docker image inspect $Image --format '{{.Id}}' | Out-Null
if ($LASTEXITCODE -ne 0) {
    throw "Build the standalone image first: docker build -t $Image `"$PSScriptRoot`""
}
New-Item -ItemType Directory -Path $OutputDirectory -Force | Out-Null
$outputPath = (Resolve-Path -LiteralPath $OutputDirectory).Path
$before = @(Get-ChildItem -LiteralPath $outputPath -Filter 'rased-weekly-*.zip' | ForEach-Object FullName)
$arguments = @(
    'run', '--rm', '-it', '--read-only', '--tmpfs', '/tmp:rw,nosuid,size=64m',
    '--cap-drop=ALL', '--security-opt=no-new-privileges',
    '--mount', "type=bind,source=$outputPath,target=/output",
    $Image, '--api-base', $ApiBase, '--dashboard-url', $DashboardUrl,
    '--port', "$PortCd"
)
if ($WeekStart) { $arguments += @('--week-start', $WeekStart) }
docker @arguments
if ($LASTEXITCODE -ne 0) {
    throw "Export stopped. Read the error above; no existing report or production service was changed."
}
$archive = Get-ChildItem -LiteralPath $outputPath -Filter 'rased-weekly-*.zip' |
    Where-Object { $_.FullName -notin $before } |
    Sort-Object LastWriteTime -Descending |
    Select-Object -First 1
if (-not $archive) { throw "No new export package was produced." }
$folder = Join-Path $outputPath $archive.BaseName
Expand-Archive -LiteralPath $archive.FullName -DestinationPath $folder
Write-Host "Output: $folder" -ForegroundColor Green
Get-ChildItem -LiteralPath $folder -File | Select-Object Name, Length
Write-Host 'The EML is an email draft. Nothing has been sent.'
