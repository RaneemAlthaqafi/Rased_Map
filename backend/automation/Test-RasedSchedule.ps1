$ErrorActionPreference = 'Stop'
$tokens = $null; $errors = $null
$tree = [Management.Automation.Language.Parser]::ParseFile((Join-Path $PSScriptRoot 'Invoke-RasedSync.ps1'), [ref]$tokens, [ref]$errors)
if ($errors.Count) { throw ($errors | Out-String) }
$function = $tree.Find({ param($node) $node -is [Management.Automation.Language.FunctionDefinitionAst] -and $node.Name -eq 'Get-Due' }, $true)
Invoke-Expression $function.Extent.Text
$cases = @(
    @('2026-09-21T11:00:00','daily','2026-09-21'),
    @('2026-09-21T09:59:00','daily','2026-09-20'),
    @('2026-09-21T11:00:00','weekly','2026-09-15'),
    @('2026-09-22T09:59:00','weekly','2026-09-15'),
    @('2026-09-22T10:00:00','weekly','2026-09-22'),
    @('2026-09-22T11:00:00','weekly','2026-09-15','20:00'),
    @('2026-09-22T19:59:00','weekly','2026-09-15','20:00'),
    @('2026-09-22T21:00:00','weekly','2026-09-22','20:00'),
    @('2026-09-23T11:00:00','weekly','2026-09-22','20:00'),
    @('2026-10-01T09:59:00','monthly','2026-09-01'),
    @('2026-10-01T10:00:00','monthly','2026-10-01'),
    @('2027-01-01T09:00:00','monthly','2026-12-01')
)
foreach ($case in $cases) {
    $now = [datetime]::ParseExact($case[0], 'yyyy-MM-ddTHH:mm:ss', [Globalization.CultureInfo]::InvariantCulture)
    $actual = (Get-Due $case[1] $(if ($case.Count -gt 3) { $case[3] } else { '10:00' })).ToString('yyyy-MM-dd')
    if ($actual -ne $case[2]) { throw ('Schedule mismatch: ' + ($case -join ',') + ' got ' + $actual) }
}
Write-Output ('Passed ' + $cases.Count + ' schedule boundaries')
