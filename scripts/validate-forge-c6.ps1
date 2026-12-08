param([Parameter(Mandatory=$true)][string]$ExpectedCommit)

$ErrorActionPreference = "Stop"
$root = "C:\PROYECTOS WEB 2026\SBN\sbn-forge-v0.1.0"
Set-Location -LiteralPath $root

function Invoke-Checked {
    param([string]$Command, [string[]]$Arguments)
    & $Command @Arguments
    if ($LASTEXITCODE -ne 0) { throw "$Command failed: $LASTEXITCODE" }
}

$branch = git branch --show-current
if ($LASTEXITCODE -ne 0 -or $branch -ne "feature/studio-core-02") {
    throw "Unexpected branch."
}
$remote = git remote get-url origin
if ($LASTEXITCODE -ne 0 -or $remote -notmatch '^(https://github\.com/|git@github\.com:)SIMORUELAS/sbn-forge(\.git)?$') {
    throw "Unexpected repository."
}
$status = @(git status --porcelain)
if ($LASTEXITCODE -ne 0 -or $status.Count -ne 0) { throw "Working tree must be clean." }

$head = (git rev-parse HEAD).Trim()
if ($LASTEXITCODE -ne 0 -or $head -ne $ExpectedCommit) { throw "Unexpected commit." }
$evidence = Join-Path ([IO.Path]::GetTempPath()) ("forge-c6-" + [Guid]::NewGuid().ToString("N") + ".json")
# No live integration or deployment is authorized by this script.
# Run only the affected unit suites, not PostgreSQL integration suites.
if ($PSVersionTable.PSEdition -ne "Desktop" -or -not [Environment]::Is64BitProcess) {
    throw "Windows PowerShell 5.1 64-bit required."
}
$tokens = $null
$parseErrors = $null
[void][System.Management.Automation.Language.Parser]::ParseFile(
    (Join-Path $root "scripts\forge-pg-c6-native-observation.ps1"), [ref]$tokens, [ref]$parseErrors)
if ($parseErrors.Count -ne 0) { throw "Native collector syntax invalid." }
Write-Host "Native collector syntax OK (not executed)."
Invoke-Checked "npm.cmd" @("run", "lint")
Invoke-Checked "npm.cmd" @("test", "--", "--runTestsByPath",
    "tests/studio-composite-pg-c6-identity-review.test.js",
    "--json", "--outputFile=$evidence")
$result = Get-Content -LiteralPath $evidence -Raw | ConvertFrom-Json
if ($result.numTotalTests -ne 32 -or $result.numPassedTests -ne 32 -or $result.numFailedTests -ne 0 -or $result.numPassedTestSuites -ne 1) {
    throw "Unexpected test totals."
}
Write-Host "Evidence: $evidence"
Get-FileHash -LiteralPath $evidence -Algorithm SHA256

Invoke-Checked "git" @("diff", "--exit-code")
$finalStatus = @(git status --porcelain)
if ($LASTEXITCODE -ne 0 -or $finalStatus.Count -ne 0) { throw "Working tree changed." }
Invoke-Checked "git" @("log", "-1", "--oneline")
Write-Host "C6 software validation completed. No physical operation authorized." -ForegroundColor Green
