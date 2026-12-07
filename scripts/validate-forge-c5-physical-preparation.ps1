param()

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

# No live integration or deployment is authorized by this script.
# Run only the affected unit suites, not PostgreSQL integration suites.
if ($PSVersionTable.PSEdition -ne "Desktop" -or -not [Environment]::Is64BitProcess) {
    throw "Windows PowerShell 5.1 64-bit required."
}
foreach ($name in @("forge-pg-c5-physical-inventory.ps1", "forge-pg-c5-native-access.ps1")) {
    $tokens = $null
    $errors = $null
    $null = [System.Management.Automation.Language.Parser]::ParseFile(
        (Join-Path $PSScriptRoot $name), [ref]$tokens, [ref]$errors)
    if ($errors.Count -gt 0) { throw ($errors | Out-String) }
    Write-Host "Syntax OK: $name" -ForegroundColor Green
}
Invoke-Checked "npm.cmd" @("run", "lint")
Invoke-Checked "npm.cmd" @("test", "--", "--runTestsByPath",
    "tests/studio-composite-pg-c5-startup-review.test.js",
    "tests/studio-composite-pg-c5-physical-review.test.js",
    "tests/studio-composite-pg-c5-ntfs-policy.test.js",
    "tests/studio-composite-pg-c5-provenance-review.test.js",
    "tests/studio-composite-pg-c5-reservation-rehearsal.test.js")

Invoke-Checked "git" @("diff", "--exit-code")
$finalStatus = @(git status --porcelain)
if ($LASTEXITCODE -ne 0 -or $finalStatus.Count -ne 0) { throw "Working tree changed." }
Invoke-Checked "git" @("log", "-1", "--oneline")
Write-Host "C5 software review validation completed. No physical operation authorized." -ForegroundColor Green
