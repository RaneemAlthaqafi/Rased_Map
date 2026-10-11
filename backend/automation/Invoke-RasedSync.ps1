[CmdletBinding()]
param([string]$Root = $PSScriptRoot, [switch]$CheckOnly)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Net.Http
$config = Get-Content -LiteralPath (Join-Path $Root 'config.json') -Raw | ConvertFrom-Json
$zone = [TimeZoneInfo]::FindSystemTimeZoneById('Arab Standard Time')
$now = [TimeZoneInfo]::ConvertTimeFromUtc([DateTime]::UtcNow, $zone)
$lock = $null
$failed = $false
function Write-RunLog($Environment, $Dataset, $Status, $Message) {
    $entry = @{ time = [DateTime]::UtcNow.ToString('o'); environment = $Environment; dataset = $Dataset; status = $Status; message = $Message }
    $line = $entry | ConvertTo-Json -Compress
    Add-Content -LiteralPath (Join-Path $Root ('sync-' + $now.ToString('yyyy-MM') + '.jsonl')) -Value $line -Encoding UTF8
    Write-Output $line
}
function Get-Due($Frequency, $DueTime = '10:00') {
    # Producer publication time for this dataset (Riyadh), e.g. daily 10:00, weekly Tuesday 15:00.
    $publish = [DateTime]::ParseExact($DueTime, 'HH:mm', [Globalization.CultureInfo]::InvariantCulture).TimeOfDay
    $date = $now.Date.Add($publish)
    if ($Frequency -eq 'weekly') { $date = $date.AddDays(-(([int]$now.DayOfWeek + 5) % 7)) }
    if ($Frequency -eq 'monthly') { $date = (Get-Date -Year $now.Year -Month $now.Month -Day 1).Date.Add($publish) }
    if ($date -gt $now) {
        if ($Frequency -eq 'weekly') { $date = $date.AddDays(-7) }
        elseif ($Frequency -eq 'monthly') { $date = $date.AddMonths(-1) }
        else { $date = $date.AddDays(-1) }
    }
    return $date
}
try {
    try { $lock = [IO.File]::Open((Join-Path $Root 'run.lock'), 'OpenOrCreate', 'ReadWrite', 'None') }
    catch [IO.IOException] { exit 0 }
    foreach ($environment in $config.environments) {
        try {
            $credential = Import-Clixml -LiteralPath (Join-Path $Root $environment.credential)
            $body = @{ email = $credential.UserName; password = $credential.GetNetworkCredential().Password } | ConvertTo-Json
            $auth = Invoke-RestMethod ($environment.url + '/api/auth/login') -Method Post -ContentType 'application/json' -Body $body -TimeoutSec 60
            $body = $null
            $credential = $null
            if ($auth.user.role -ne 'admin' -or -not $auth.token) { throw 'An administrator account is required' }
            $headers = @{ Authorization = 'Bearer ' + $auth.token }
            $status = Invoke-RestMethod ($environment.url + '/api/ingestion/status') -Headers $headers -TimeoutSec 60
            if ($status.protocol -ne 'rased-scheduled-ingestion-v1') { throw 'Backend does not support safe incremental ingestion; upgrade it first' }
            if ($CheckOnly) { Write-RunLog $environment.name '*' 'ready' $status.protocol; continue }
            if ($now.Hour -lt 10) { continue }
        } catch {
            $failed = $true
            Write-RunLog $environment.name '*' 'failed' $_.Exception.Message
            continue
        }
        foreach ($dataset in $config.datasets) {
            $local = $null
            try {
                $due = Get-Due $dataset.frequency $(if ($dataset.due) { $dataset.due } else { '10:00' })
                $files = @(Get-ChildItem -LiteralPath $config.source -File | Where-Object {
                    $_.BaseName -like $dataset.pattern -and $_.Extension -in '.csv','.xlsx' -and $_.BaseName -notmatch '(?i)(SAMPLE|MINI)'
                } | Sort-Object LastWriteTimeUtc -Descending)
                if ($files.Count -eq 0) { throw 'Source file not found; will retry' }
                $source = $files[0]
                if ($files.Count -gt 1 -and $files[1].LastWriteTimeUtc -eq $source.LastWriteTimeUtc) { throw 'Ambiguous newest source files; refusing to guess' }
                $modified = [TimeZoneInfo]::ConvertTimeFromUtc($source.LastWriteTimeUtc, $zone)
                # Producers may publish the night before the 10:00 due time; anything older than the previous period is stale.
                $earliest = if ($dataset.frequency -eq 'weekly') { $due.AddDays(-7) } elseif ($dataset.frequency -eq 'monthly') { $due.AddMonths(-1) } else { $due.AddDays(-1) }
                if ($modified -lt $earliest.Date) { throw 'Source has not been refreshed since the previous period; will retry' }
                if (([DateTime]::UtcNow - $source.LastWriteTimeUtc).TotalSeconds -lt 120) { throw 'Source is still recent; waiting for export completion' }
                $marker = Join-Path $Root ($environment.name + '-' + $dataset.kind + '.json')
                $previous = if (Test-Path -LiteralPath $marker) { Get-Content -LiteralPath $marker -Raw | ConvertFrom-Json } else { $null }
                $remote = $status.latest.($dataset.kind)
                $signature = $source.FullName + '|' + $source.Length + '|' + $source.LastWriteTimeUtc.Ticks
                if ($previous -and $previous.period -eq $due.ToString('yyyy-MM-dd') -and $previous.signature -eq $signature -and $remote.sha256 -eq $previous.sha256) { continue }
                $local = Join-Path $Root ('staged-' + [Guid]::NewGuid().ToString('N') + $source.Extension)
                # Deny writers while making a private snapshot; never move/delete the shared file.
                $input = [IO.File]::Open($source.FullName, 'Open', 'Read', 'Read')
                try {
                    $output = [IO.File]::Create($local)
                    try { $input.CopyTo($output) } finally { $output.Dispose() }
                } finally { $input.Dispose() }
                $hash = (Get-FileHash -LiteralPath $local -Algorithm SHA256).Hash.ToLowerInvariant()
                $client = [Net.Http.HttpClient]::new()
                $client.Timeout = [TimeSpan]::FromMinutes(30)
                $multipart = [Net.Http.MultipartFormDataContent]::new()
                $stream = [IO.File]::OpenRead($local)
                $response = $null
                try {
                    $multipart.Add([Net.Http.StreamContent]::new($stream), 'file', $source.Name)
                    $client.DefaultRequestHeaders.Authorization = [Net.Http.Headers.AuthenticationHeaderValue]::new('Bearer', $auth.token)
                    $client.DefaultRequestHeaders.Add('X-Source-Sha256', $hash)
                    $response = $client.PostAsync(($environment.url + '/api/ingestion/' + $dataset.kind), $multipart).GetAwaiter().GetResult()
                    if (-not $response.IsSuccessStatusCode) { throw ('Upload HTTP ' + [int]$response.StatusCode + ': ' + $response.Content.ReadAsStringAsync().GetAwaiter().GetResult()) }
                    $receipt = $response.Content.ReadAsStringAsync().GetAwaiter().GetResult() | ConvertFrom-Json
                    if ($receipt.sha256 -ne $hash -or $receipt.status -ne 'ok') { throw 'Upload receipt did not match source checksum' }
                } finally {
                    if ($response) { $response.Dispose() }
                    $multipart.Dispose(); $stream.Dispose(); $client.Dispose()
                }
                $state = @{ period = $due.ToString('yyyy-MM-dd'); signature = $signature; sha256 = $hash; rows = $receipt.rows; completed = [DateTime]::UtcNow.ToString('o') }
                $temporary = $marker + '.tmp'
                [IO.File]::WriteAllText($temporary, ($state | ConvertTo-Json), [Text.UTF8Encoding]::new($false))
                Move-Item -LiteralPath $temporary -Destination $marker -Force
                Write-RunLog $environment.name $dataset.kind 'success' ('Imported rows: ' + $receipt.rows)
            } catch {
                $failed = $true
                Write-RunLog $environment.name $dataset.kind 'failed' $_.Exception.Message
            } finally {
                if ($local -and (Test-Path -LiteralPath $local)) { Remove-Item -LiteralPath $local -Force }
            }
        }
    }
} finally { if ($lock) { $lock.Dispose() } }
if ($failed) { exit 1 }
